import { afterEach, describe, expect, it, vi } from "vitest";

import { ATOM, AtomGamepadKeys, atomKeyForCharacter, getKeyMapAtom } from "../../src/keymap-atom.js";
import {
    BBC,
    bbcKeyForCharacter,
    compactKeyForCharacter,
    getKeyMap,
    hostKeyCodes,
    keyCodes,
    KeyLayout,
    ShiftOverride,
    stringToBBCKeys,
} from "../../src/keymap.js";
import { fake6502 } from "../../src/fake6502.js";
import { findModel } from "../../src/models.js";
import { processInputParams } from "../../src/web/parameters.js";

describe("Keyboard mapping", function () {
    it("maps simple strings to BBC keys correctly", function () {
        expect(stringToBBCKeys("\n\t ")).toEqual([BBC.RETURN, BBC.TAB, BBC.SPACE]);
        expect(stringToBBCKeys("ABC")).toEqual([BBC.A, BBC.B, BBC.C]);
        expect(stringToBBCKeys("123")).toEqual([BBC.K1, BBC.K2, BBC.K3]);
        expect(stringToBBCKeys("a")).toEqual([BBC.CAPSLOCK, BBC.A, BBC.CAPSLOCK]);
        expect(stringToBBCKeys("!")).toEqual([BBC.SHIFT, BBC.K1, BBC.SHIFT]);
    });
});

describe("A machine's keymap", function () {
    const keysOf = (name, keymap) => fake6502(findModel(name), { keymap }).keyboardInterface;
    const bothShifts = (keys, code) => [keys.keyMapping(code, false), keys.keyMapping(code, true)];

    it.each([
        ["B-DFS1.2", [], keyCodes.ENTER, BBC.RETURN],
        ["B-DFS1.2", [{ host: "ENTER", key: "COPY" }], keyCodes.ENTER, BBC.COPY],
        ["Atom", [{ host: "ENTER", key: "LOCK" }], keyCodes.ENTER, ATOM.LOCK],
        ["B-DFS1.2", [{ host: "SHIFT", key: "COPY" }], keyCodes.SHIFT_LEFT, BBC.COPY],
        ["B-DFS1.2", [{ host: "SHIFT", key: "COPY" }], keyCodes.SHIFT_RIGHT, BBC.COPY],
        ["B-DFS1.2", [{ host: "HASH", key: "COPY" }], keyCodes.BACKSLASH, BBC.COPY],
        ["B-DFS1.2", [{ host: "CLEAR", key: "COPY" }], keyCodes.NUMLOCK, BBC.COPY],
        ["B-DFS1.2", [{ host: "WINDOWS_RIGHT", key: "SHIFTLOCK" }], keyCodes.WINDOWS_RIGHT, BBC.SHIFTLOCK],
    ])("on a %s with %o, makes the host's %s the machine's %o", function (name, keymap, code, key) {
        expect(bothShifts(keysOf(name, keymap), code)).toEqual([key, key]);
    });

    it.each([
        ["B-DFS1.2", [{ host: "ENTER", key: "LOCK" }], 'Keymap: "LOCK" is not a key on the emulated machine'],
        ["Atom", [{ host: "ENTER", key: "F0" }], 'Keymap: "F0" is not a key on the emulated machine'],
        ["B-DFS1.2", [{ host: "RETURN", key: "COPY" }], 'Keymap: "RETURN" is not a host key'],
        ["B-DFS1.2", [{ native: "ENTER", key: "COPY" }], 'Keymap: "undefined" is not a host key'],
        ["B-DFS1.2", [{ host: "ENTER", key: "toString" }], 'Keymap: "toString" is not a key on the emulated machine'],
        ["B-DFS1.2", [{ host: "constructor", key: "COPY" }], 'Keymap: "constructor" is not a host key'],
    ])("refuses on a %s %o", function (name, keymap, error) {
        expect(() => keysOf(name, keymap)).toThrow(error);
    });

    it("is each machine's own, through a change of layout", function () {
        const copying = keysOf("B-DFS1.2", [{ host: "ENTER", key: "COPY" }]);
        const spacing = keysOf("B-DFS1.2", [{ host: "ENTER", key: "SPACE" }]);
        copying.setKeyLayout(KeyLayout.natural);
        expect([copying.keyMapping(keyCodes.ENTER, false), spacing.keyMapping(keyCodes.ENTER, false)]).toEqual([
            BBC.COPY,
            BBC.SPACE,
        ]);
    });

    describe("from the URL's KEY. parameters", function () {
        const keymapFrom = (params, machineKeys) => {
            const keymap = [];
            const warnings = processInputParams(params, {
                machineKeys,
                hostKeyCodes,
                keymap,
                gamepad: { remap: () => null },
            });
            return { keymap, warnings };
        };

        it("binds the host key the parameter names", function () {
            const { keymap } = keymapFrom({ "KEY.ENTER": "COPY" }, BBC);
            expect(bothShifts(keysOf("B-DFS1.2", keymap), keyCodes.ENTER)).toEqual([BBC.COPY, BBC.COPY]);
        });

        it("ignores unknown host and machine key names", function () {
            // RETURN is the BBC's name for the key the host calls ENTER: not a host key name.
            const { keymap, warnings } = keymapFrom(
                { "KEY.RETURN": "COPY", "KEY.ENTER": "NOTAKEY", "KEY.TAB": "toString", "KEY.constructor": "COPY" },
                BBC,
            );
            expect(warnings).toHaveLength(4);
            expect(keymap).toEqual([]);
        });
    });
});

describe.each([
    {
        machine: "BBC",
        keyFor: bbcKeyForCharacter,
        shifted: {
            "!": { key: BBC.K1, shift: true, upperCase: true },
            "*": { key: BBC.COLON_STAR, shift: true, upperCase: true },
            "?": { key: BBC.SLASH, shift: true, upperCase: true },
        },
        unshifted: {
            "@": { key: BBC.AT, shift: false, upperCase: true },
            "^": { key: BBC.HAT_TILDE, shift: false, upperCase: true },
            ":": { key: BBC.COLON_STAR, shift: false, upperCase: true },
        },
        unprintable: ["`", "\u00e9"],
    },
    {
        machine: "Master Compact",
        keyFor: compactKeyForCharacter,
        shifted: {
            "@": { key: BBC.K0, shift: true, upperCase: true },
            "!": { key: BBC.K1, shift: true, upperCase: true },
            "\u00a3": { key: BBC.UNDERSCORE_POUND, shift: true, upperCase: true },
        },
        unshifted: {
            0: { key: BBC.K0, shift: false, upperCase: true },
            "^": { key: BBC.HAT_TILDE, shift: false, upperCase: true },
            ":": { key: BBC.COLON_STAR, shift: false, upperCase: true },
        },
        unprintable: ["`", "\u00e9"],
    },
    {
        machine: "Atom",
        keyFor: atomKeyForCharacter,
        shifted: {
            "!": { key: ATOM.K1, shift: true },
            "=": { key: ATOM.MINUS_EQUALS, shift: true },
            "|": { key: ATOM.BACKSLASH, shift: true },
        },
        unshifted: {
            "@": { key: ATOM.AT, shift: false },
            "^": { key: ATOM.UP_ARROW, shift: false },
            ":": { key: ATOM.COLON_STAR, shift: false },
        },
        unprintable: ["_", "\u00a3"],
    },
])("How a $machine keyboard types a character", function ({ machine, keyFor, shifted, unshifted, unprintable }) {
    it("puts the shifted characters on their unshifted key", function () {
        for (const [char, expected] of Object.entries(shifted)) expect(keyFor(char)).toEqual(expected);
    });

    it(`knows the characters the ${machine} prints without shift, where a PC needs it`, function () {
        for (const [char, expected] of Object.entries(unshifted)) expect(keyFor(char)).toEqual(expected);
    });

    it(`has nothing for a character the ${machine} cannot print`, function () {
        for (const char of unprintable) expect(keyFor(char)).toBeNull();
    });
});

describe("Building a key map", function () {
    afterEach(function () {
        vi.restoreAllMocks();
    });

    it.each([
        ["BBC", getKeyMap],
        ["Master Compact", (layout) => getKeyMap(layout, compactKeyForCharacter)],
        ["Atom", getKeyMapAtom],
    ])(
        "binds no host key to two machine keys in any layout of the %s, and knows no other layout",
        function (_machine, build) {
            const log = vi.spyOn(console, "log").mockImplementation(() => {});
            for (const layout of Object.values(KeyLayout)) build(layout);
            expect(log).not.toHaveBeenCalled();
            expect(() => build("dvorak")).toThrow("Unknown key layout: dvorak");
        },
    );
});

describe("How the BBC alone types a character", function () {
    it("asks for the caps lock the other way round for lower case", function () {
        expect(bbcKeyForCharacter("A")).toEqual({ key: BBC.A, shift: false, upperCase: true });
        expect(bbcKeyForCharacter("a")).toEqual({ key: BBC.A, shift: false, upperCase: false });
    });

    it("puts the pound sign on shift and the underscore key, where the BBC draws it", function () {
        expect(bbcKeyForCharacter("\u00a3")).toEqual({ key: BBC.UNDERSCORE_POUND, shift: true, upperCase: true });
    });
});

describe("How the Atom alone types a character", function () {
    it("asks for the lock only for letters", function () {
        expect(atomKeyForCharacter("A")).toEqual({ key: ATOM.A, shift: false, upperCase: true });
        expect(atomKeyForCharacter("a")).toEqual({ key: ATOM.A, shift: false, upperCase: false });
        expect(atomKeyForCharacter("1")).toEqual({ key: ATOM.K1, shift: false });
    });
});

describe("The BBC's natural key map", function () {
    it("holds the BBC's shift its own way where it disagrees with the host's", function () {
        const keyMap = getKeyMap("natural");
        expect(keyMap[true]["^"]).toEqual([...BBC.HAT_TILDE, false]);
        expect(keyMap[false]['"']).toEqual([...BBC.K2, true]);
        expect(keyMap[true]['"']).toEqual(BBC.K2);
        expect(keyMap[false]["6"]).toEqual(BBC.K6);
        expect(keyMap[true][" "]).toEqual(BBC.SPACE);
    });

    it("types @ on the Compact as shift and 0, and leaves its blank key to the other layouts", function () {
        const keyMap = getKeyMap("natural", compactKeyForCharacter);
        expect(keyMap[true]["@"]).toEqual(BBC.K0);
        expect(keyMap[false]["@"]).toEqual([...BBC.K0, true]);
        expect(keyMap[true]["0"]).toEqual([...BBC.K0, false]);
        const isBlankKey = ([column, row]) => column === BBC.AT[0] && row === BBC.AT[1];
        expect(Object.values(keyMap[false]).filter(isBlankKey)).toEqual([]);
        expect(Object.values(keyMap[true]).filter(isBlankKey)).toEqual([]);
    });
});

describe("What a model types for a string", function () {
    it("follows the model's keyboard", function () {
        expect(findModel("Master").stringToKeys("@")).toEqual([BBC.AT]);
        expect(findModel("MasterCompact").stringToKeys("@")).toEqual([BBC.SHIFT, BBC.K0, BBC.SHIFT]);
    });
});

describe("The Atom's key map", function () {
    const Letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

    it("keys the natural layout by the character the host produced, in either case", function () {
        const keyMap = getKeyMapAtom("natural");
        for (const shiftDown of [false, true]) {
            for (const letter of Letters) {
                expect(keyMap[shiftDown][letter]).toEqual(ATOM[letter]);
                expect(keyMap[shiftDown][letter.toLowerCase()]).toEqual(ATOM[letter]);
            }
        }
        expect(keyMap[false]["2"]).toEqual(ATOM.K2);
    });

    it("holds the Atom's shift its own way where it disagrees with the host's", function () {
        const keyMap = getKeyMapAtom("natural");
        // US: shift and 2 for `@`, which the Atom prints without shift.
        expect(keyMap[true]["@"]).toEqual([...ATOM.AT, false]);
        expect(keyMap[false]["@"]).toEqual(ATOM.AT);
        // US: `=` has a key of its own, where the Atom shifts `-`.
        expect(keyMap[false]["="]).toEqual([...ATOM.MINUS_EQUALS, true]);
        expect(keyMap[true]["="]).toEqual(ATOM.MINUS_EQUALS);
    });

    it("leaves the host's shift alone on space", function () {
        const keyMap = getKeyMapAtom("natural");
        expect(keyMap[true][" "]).toEqual(ATOM.SPACE);
        expect(keyMap[false][" "]).toEqual(ATOM.SPACE);
    });

    it("puts the host's caps lock on the Atom's lock in the natural layout", function () {
        expect(getKeyMapAtom("natural")[false][keyCodes.CAPSLOCK]).toEqual(ATOM.LOCK);
    });

    it("gives every letter its own key in each layout", function () {
        for (const layout of ["physical", "gaming", "natural"]) {
            const keyMap = getKeyMapAtom(layout);
            for (const letter of Letters) expect(keyMap[false][`Key${letter}`]).toEqual(ATOM[letter]);
        }
    });

    it("keeps the physical layout where a real Atom has its keys", function () {
        const keyMap = getKeyMapAtom("physical");
        expect(keyMap[false][keyCodes.K2]).toEqual(ATOM.K2);
        expect(keyMap[false][keyCodes.EQUALS]).toEqual(ATOM.COLON_STAR);
        expect(keyMap[false][keyCodes.LEFT_SQUARE_BRACKET]).toEqual(ATOM.AT);
        expect(keyMap[false][keyCodes.SHIFT_LEFT]).toEqual(ATOM.CTRL);
    });

    it("keeps the gaming layout's digits and caps lock", function () {
        const keyMap = getKeyMapAtom("gaming");
        expect(keyMap[false][keyCodes.K0]).toEqual(ATOM.K0);
        expect(keyMap[false][keyCodes.CAPSLOCK]).toEqual(ATOM.CTRL);
    });

    it("names no key, and binds nothing, a gamepad included, where the Atom's matrix has no key", function () {
        const NoKey = new Set(["0,0", "1,0", "7,1", "8,1", "9,1"]);
        const lands = ([col, row]) => NoKey.has(`${col},${row}`);
        expect(Object.entries(ATOM).filter(([, key]) => lands(key))).toEqual([]);
        expect(Object.entries(AtomGamepadKeys).filter(([, key]) => lands(key))).toEqual([]);
        for (const layout of ["physical", "gaming", "natural"]) {
            for (const shiftDown of [false, true]) {
                const keyMap = getKeyMapAtom(layout)[shiftDown];
                expect(
                    Object.keys(keyMap).filter((code) => lands(keyMap[code])),
                    layout,
                ).toEqual([]);
            }
        }
    });

    it.each([
        ["LEFT", [...ATOM.LEFT_RIGHT, true]],
        ["RIGHT", [...ATOM.LEFT_RIGHT, false]],
        ["UP", [...ATOM.UP_DOWN, false]],
        ["DOWN", [...ATOM.UP_DOWN, true]],
    ])("puts the host's %s on a cursor key, with SHIFT for the direction, in every layout", function (name, key) {
        for (const layout of ["physical", "gaming", "natural"]) {
            for (const shiftDown of [false, true]) {
                expect(getKeyMapAtom(layout)[shiftDown][keyCodes[name]]).toEqual(key);
            }
        }
    });

    it.each([
        ["physical", [keyCodes.BACKSPACE, keyCodes.DELETE]],
        ["natural", [keyCodes.BACKSPACE, keyCodes.DELETE]],
        ["gaming", [keyCodes.MENU]],
    ])("reaches DELETE in the %s layout", function (layout, codes) {
        const keyMap = getKeyMapAtom(layout);
        for (const code of codes) expect(keyMap[false][code]).toEqual(ATOM.DELETE);
    });
});

describe("ShiftOverride", function () {
    const Shift = [0, 0];
    const Shared = [4, 0];
    const Mappings = {
        S: Shift,
        P: [1, 0],
        N: [2, 0, false],
        Y: [3, 0, true],
        U: [...Shared, false],
        D: [...Shared, true],
    };

    function makeMatrix() {
        return Array.from({ length: Shared[0] + 1 }, () => new Uint8Array(1));
    }

    function shiftAfter(shift, keys, step) {
        shift.setMapped(keys, Mappings[step[0]], step[1] === "+" ? 1 : 0);
        return keys[Shift[0]][Shift[1]];
    }

    // Each step is a key (S the shift key, P plain, N and Y forcing SHIFT off and on, U and D forcing it off and on
    // through one shared key), + or - for down or up, the SHIFT the matrix then holds, and for U and D the shared key.
    it.each([
        ["follows the shift key", "S+1 P+1 P-1 S-0"],
        ["forces SHIFT off while a key is down, then gives the shift key back", "S+1 N+0 N-1"],
        ["keeps SHIFT forced when the shift key goes first", "S+1 N+0 S-0 N-0"],
        ["holds a forced SHIFT through a plain key", "Y+1 P+1 P-1 Y-0"],
        ["lets the later of two forcing keys win, and hands the force back on its release", "Y+1 N+0 N-1"],
        ["keeps the later force when the earlier forcing key goes up", "S+1 Y+1 N+0 Y-0"],
        ["keeps a shared key down, and its force, while either mapping holds it", "D+11 U+01 U-11 D-00"],
        ["keeps a shared key down when the earlier mapping goes up", "U+01 D+11 U-11 D-00"],
    ])("%s", function (_, steps) {
        const keys = makeMatrix();
        const shift = new ShiftOverride(Shift);
        for (const step of steps.split(" ")) {
            expect(shiftAfter(shift, keys, step), step).toBe(Number(step[2]));
            if (step[3]) expect(keys[Shared[0]][Shared[1]], step).toBe(Number(step[3]));
        }
    });

    it("leaves a SHIFT set on the matrix directly to plain keys", function () {
        const keys = makeMatrix();
        keys[Shift[0]][Shift[1]] = 1;
        expect(shiftAfter(new ShiftOverride(Shift), keys, "P+")).toBe(1);
    });

    it("forgets a forced SHIFT on clear", function () {
        const shift = new ShiftOverride(Shift);
        shiftAfter(shift, makeMatrix(), "Y+");
        shift.clear();
        expect(shiftAfter(shift, makeMatrix(), "P+")).toBe(0);
    });

    it.each([
        ["Y", 1],
        ["N", 0],
    ])("carries the SHIFT %s forces through state and restore", function (forcingKey, forcedShift) {
        const shift = new ShiftOverride(Shift);
        shiftAfter(shift, makeMatrix(), `${forcingKey}+`);
        const carried = new ShiftOverride(Shift);
        carried.restore(shift.state());

        const keys = makeMatrix();
        keys[Shift[0]][Shift[1]] = 1 - forcedShift;
        expect(shiftAfter(carried, keys, "P+")).toBe(forcedShift);
    });
});
