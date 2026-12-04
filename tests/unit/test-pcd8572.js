import { describe, it, expect, vi } from "vitest";
import { localStoragePersistence } from "../../src/cmos.js";
import { EepromStorageFormat, Pcd8572, defaultEeprom, eepromStore } from "../../src/pcd8572.js";
import { i2cMaster } from "../helpers/i2c-master.js";

const WriteAddress = 0xa0;
const ReadAddress = 0xa1;
const EepromBytes = 128;

/** A master on `chip`'s lines, which are pulled up and either end may pull low. */
function i2cMasterOn(chip) {
    let released = true;
    return i2cMaster(
        {
            drive(scl, sda) {
                released = sda;
                chip.setLines(scl, sda && chip.sdaOut);
            },
            data: () => released && chip.sdaOut,
        },
        WriteAddress,
    );
}

function storage(stored = null) {
    return { load: vi.fn(() => stored && [...stored]), save: vi.fn() };
}

const lastSaved = (persistence) => persistence.save.mock.lastCall[0];

describe("PCD8572", () => {
    it("starts from MOS 5.10's defaults and reads them all back in one sequential read", () => {
        expect(i2cMasterOn(new Pcd8572(null)).read(0, EepromBytes)).toEqual(defaultEeprom);
    });

    it.each([
        ["&A0, its write address", WriteAddress, true],
        ["&A1, its read address", ReadAddress, true],
        ["&00, the general call", 0x00, false],
        ["&A2, another PCD8572's", 0xa2, false],
        ["&B0, another device's", 0xb0, false],
    ])("answers %s: %s", (_, address, acknowledged) => {
        const master = i2cMasterOn(new Pcd8572(null));
        master.start();
        expect(master.send(address)).toBe(acknowledged);
    });

    it("lets the data line go after a device address it does not answer, until the next START", () => {
        const chip = new Pcd8572(null);
        const master = i2cMasterOn(chip);
        master.start();
        master.send(0xa2);
        expect(master.send(0x00)).toBe(false);
        expect(master.read(11)).toBe(defaultEeprom[11]);
    });

    it.each([
        ["one byte", 1, 3],
        ["two bytes, the first acknowledged", 2, 4],
    ])("reads on from the last byte it sent after a random read of %s", (_, count, next) => {
        const master = i2cMasterOn(new Pcd8572(null));
        master.read(3, count);
        master.start();
        master.send(ReadAddress);
        expect(master.receive(false)).toBe(defaultEeprom[next]);
    });

    it("writes what it is sent from the address given, wrapping the address within its 128 bytes", () => {
        const persistence = storage();
        const master = i2cMasterOn(new Pcd8572(persistence));
        master.write(0xff, 0x12, 0x34);
        expect([master.read(0x7f), master.read(0)]).toEqual([0x12, 0x34]);
        expect([lastSaved(persistence)[0x7f], lastSaved(persistence)[0]]).toEqual([0x12, 0x34]);
    });

    it("loads what was kept, saves it straight back, and takes the station number from a fitted Econet", () => {
        const kept = Array.from({ length: EepromBytes }, (_, address) => address);
        const persistence = storage(kept);
        const chip = new Pcd8572(persistence, { stationId: 0x42 });
        expect(i2cMasterOn(chip).read(0, 2)).toEqual([0x42, 1]);
        expect(lastSaved(persistence)).toEqual([0x42, ...kept.slice(1)]);
    });

    it.each([
        ["nothing", {}],
        ["the Master's 64 bytes, under its own key", { cmosRam: JSON.stringify(Array(64).fill(0x42)) }],
        ["64 bytes under its key", { compactEeprom: JSON.stringify(Array(64).fill(0x42)) }],
    ])("starts from the defaults when the page's storage holds %s, keeping its writes apart", (_, held) => {
        const storage = { ...held };
        const chip = new Pcd8572(localStoragePersistence(() => storage, vi.fn(), EepromStorageFormat));
        const master = i2cMasterOn(chip);
        expect(master.read(0, EepromBytes)).toEqual(defaultEeprom);
        master.write(5, 0x99);
        expect(JSON.parse(storage.compactEeprom)[5]).toBe(0x99);
        expect(storage.cmosRam).toBe(held.cmosRam);
    });

    it("keeps nothing a replay writes", () => {
        const persistence = storage();
        const chip = new Pcd8572(persistence);
        chip.replaying = () => true;
        i2cMasterOn(chip).write(5, 0x99);
        expect(chip.inspect().bytes[5]).toBe(0x99);
        expect(persistence.save).toHaveBeenCalledTimes(1);
    });

    it("reads and writes a session's settings and stores nothing, then goes back to its own", () => {
        const persistence = storage();
        const chip = new Pcd8572(persistence);
        const master = i2cMasterOn(chip);
        chip.joinSession();
        master.write(5, 0x99);
        expect(master.read(5)).toBe(0x99);
        expect(persistence.save).toHaveBeenCalledTimes(1);
        chip.leaveSession();
        expect(master.read(5)).toBe(defaultEeprom[5]);
        master.write(6, 0x77);
        expect(lastSaved(persistence)[6]).toBe(0x77);
    });

    describe("snapshots", () => {
        it("carry on a read the snapshot caught part way through, keeping nothing restored", () => {
            const chip = new Pcd8572(null);
            const master = i2cMasterOn(chip);
            master.write(3, 0x5a, 0xa5);
            master.startRead(3);
            const persistence = storage();
            const restored = new Pcd8572(persistence);
            restored.restoreState(chip.snapshotState());
            const continuing = i2cMasterOn(restored);
            expect([continuing.receive(true), continuing.receive(false)]).toEqual([0x5a, 0xa5]);
            expect(persistence.save).toHaveBeenCalledTimes(1);
        });

        it.each([
            ["an unknown phase", { phase: "dancing" }, 'Unknown EEPROM phase "dancing"'],
            ["a short store", { store: [0] }, "the settings are not 128 bytes"],
        ])("refuse %s", (_, change, message) => {
            const chip = new Pcd8572(null);
            expect(() => chip.restoreState({ ...chip.snapshotState(), ...change })).toThrow(message);
        });
    });

    it.each([
        ["not an array", "x"],
        ["127 bytes", Array(127).fill(0)],
        ["a byte over 255", [...Array(127).fill(0), 256]],
        ["a fraction", [...Array(127).fill(0), 0.5]],
    ])("refuses to store %s", (_, bytes) => {
        expect(() => eepromStore(bytes)).toThrow("the settings are not 128 bytes");
    });
});
