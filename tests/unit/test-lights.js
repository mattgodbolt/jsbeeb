import { describe, expect, it } from "vitest";

import { fittedLights, Light, litLights } from "../../src/web/lights.js";

const Bbc = { isAtom: false, hasDiscDrives: true };
const Atom = { isAtom: true, hasDiscDrives: false };
const AtomDos = { isAtom: true, hasDiscDrives: true };
const BbcLights = [Light.cassette, Light.drive0, Light.drive1, Light.capsLock, Light.shiftLock];

const processor = ({ econet = null, ...on } = {}) => ({
    tapeInterface: { motorOn: !!on.cassette },
    sysvia: { capsLockLight: !!on.capsLock, shiftLockLight: !!on.shiftLock },
    fdc: { motorOn: [!!on.drive0, !!on.drive1] },
    econet,
});
const Econet = { activityLight: () => true };

describe("lights", () => {
    it.each([
        ["a BBC", Bbc, processor(), BbcLights],
        ["a BBC with Econet", Bbc, processor({ econet: Econet }), [...BbcLights, Light.network]],
        ["an Atom", Atom, processor(), [Light.cassette]],
        ["an Atom with Econet", Atom, processor({ econet: Econet }), [Light.cassette]],
        ["an Atom with drives", AtomDos, processor(), [Light.cassette, Light.drive0, Light.drive1]],
    ])("%s has %j", (_, model, cpu, lights) => {
        expect(fittedLights(model, cpu)).toEqual(lights);
    });

    it("are lit as the machine has them, of those fitted", () => {
        const cpu = processor({ econet: Econet, capsLock: true, drive1: true });
        expect([...litLights(cpu, fittedLights(Bbc, cpu))]).toEqual([Light.drive1, Light.capsLock, Light.network]);
        expect([...litLights(cpu, [Light.cassette, Light.shiftLock])]).toEqual([]);
    });

    it("refuse a light that is not one", () => {
        expect(() => litLights(processor(), ["headlamp"])).toThrow("Unknown light: headlamp");
    });
});
