import { describe, it, expect, vi } from "vitest";

import { GamePad } from "../../src/web/gamepads.js";
import { BBC } from "../../src/keymap.js";
import { ATOM } from "../../src/keymap-atom.js";
import { findModel } from "../../src/models.js";
import { JoystickLines } from "../../src/digital-joystick.js";

const bbcGamepad = () => new GamePad(findModel("B-DFS1.2"));

describe("GamePad", function () {
    it("presses the emulated machine's keys, by default and when remapped", function () {
        const gamepad = new GamePad(findModel("Atom"));

        expect(gamepad.gamepadMapping[14]).toEqual(ATOM.K3);
        expect(gamepad.remap("A", "LOCK")).toBeNull();
        expect(gamepad.gamepadMapping[0]).toEqual(ATOM.LOCK);
    });

    describe("remap", function () {
        const leftStick = { up: [1, -1], down: [1, 1], left: [0, -1], right: [0, 1] };
        const rightStick = { up: [3, -1], down: [3, 1], left: [2, -1], right: [2, 1] };

        it.each([
            ["A", [0], []],
            ["B", [1], []],
            ["X", [2], []],
            ["Y", [3], []],
            ["LB", [4], []],
            ["RB", [5], []],
            ["LT", [6], []],
            ["RT", [7], []],
            ["BACK", [8], []],
            ["START", [9], []],
            ["FIRE1", [10], []],
            ["FIRE2", [11], []],
            ["FIRE", [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11], []],
            ["UP", [12], [leftStick.up, rightStick.up]],
            ["DOWN", [13], [leftStick.down, rightStick.down]],
            ["LEFT", [14], [leftStick.left, rightStick.left]],
            ["RIGHT", [15], [leftStick.right, rightStick.right]],
            ["UP1", [], [leftStick.up]],
            ["DOWN1", [], [leftStick.down]],
            ["LEFT1", [], [leftStick.left]],
            ["RIGHT1", [], [leftStick.right]],
            ["UP2", [], [rightStick.up]],
            ["DOWN2", [], [rightStick.down]],
            ["LEFT2", [], [rightStick.left]],
            ["RIGHT2", [], [rightStick.right]],
            ["UP3", [0], []],
            ["DOWN3", [2], []],
            ["LEFT3", [3], []],
            ["RIGHT3", [1], []],
        ])("GP.%s sets buttons %j and stick directions %j", (control, buttons, axes) => {
            const gamepad = bbcGamepad();

            expect(gamepad.remap(control, "COPY")).toBeNull();
            const buttonsSet = gamepad.gamepadMapping.flatMap((key, button) => (key === BBC.COPY ? [button] : []));
            const axesSet = gamepad.gamepadAxisMapping.flatMap((byDirection, axis) =>
                [-1, 1]
                    .filter((direction) => byDirection[direction] === BBC.COPY)
                    .map((direction) => [axis, direction]),
            );
            expect(buttonsSet).toEqual(buttons);
            expect(axesSet.sort()).toEqual([...axes].sort());
        });

        it("accepts digits with or without the K prefix", function () {
            const gamepad = bbcGamepad();

            expect(gamepad.remap("A", "0")).toBeNull();
            expect(gamepad.gamepadMapping[0]).toEqual(BBC.K0);

            expect(gamepad.remap("B", "K9")).toBeNull();
            expect(gamepad.gamepadMapping[1]).toEqual(BBC.K9);
            expect(gamepad.remapped).toEqual({ A: "K0", B: "K9" });
        });

        it.each(["NOTAKEY", "toString"])("reports %s as an unknown key without changing anything", (machineKey) => {
            const gamepad = bbcGamepad();
            const before = gamepad.gamepadMapping[0];

            expect(gamepad.remap("A", machineKey)).toMatch(/not a key on the emulated machine/);
            expect(gamepad.gamepadMapping[0]).toEqual(before);
            expect(gamepad.remapped).toEqual({});
        });

        it("reports an unknown gamepad control", function () {
            const gamepad = bbcGamepad();

            expect(gamepad.remap("WIBBLE", "COPY")).toMatch(/unknown gamepad control/);
        });
    });

    describe("fire buttons", () => {
        const pad = (pressed) => ({
            buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: !!pressed[i] })),
            axes: [0, 0, 0, 0],
        });

        it.each([
            ["no gamepads", [null, null], [false, false]],
            ["FIRE1 on the only gamepad", [{ 10: true }], [true, false]],
            ["FIRE2 on the only gamepad", [{ 11: true }], [false, true]],
            ["FIRE1 on the second gamepad", [{}, { 10: true }], [false, true]],
            ["FIRE2 on the first of two gamepads", [{ 11: true }, {}], [false, true]],
        ])("latches %s into the System VIA", (_, pads, expected) => {
            const sysvia = { setGamepadFire: vi.fn() };
            const polled = pads.map((pressed) => pressed && pad(pressed));
            bbcGamepad().update({ keyboardInterface: {}, sysvia, config: { getGamepads: () => polled } });
            expect(sysvia.setGamepadFire).toHaveBeenCalledWith(...expected);
        });
    });

    describe("on the Compact's joystick port", () => {
        const { fire, left, down, up, right } = JoystickLines;
        const compactPad = ({ buttons = {}, axes = [0, 0, 0, 0] }) => ({
            buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: !!buttons[i] })),
            axes,
        });

        it.each([
            ["no gamepad", null, 0],
            ["the left stick's click for FIRE", { buttons: { 10: true } }, fire],
            ["the left stick", { axes: [0.9, -0.9, 0, 0] }, right | up],
            ["the left stick the other way", { axes: [-0.9, 0.9, 0, 0] }, left | down],
            ["the left stick on a diagonal", { axes: [-0.7, -0.7, 0, 0] }, left | up],
            ["the left stick resting off centre", { axes: [0.2, 0.3, 0, 0] }, 0],
            ["the left stick pushed one way and straying the other", { axes: [0.95, 0.2, 0, 0] }, right],
            ["the D-pad, which presses keys", { buttons: { 12: true, 14: true } }, 0],
            ["A, which presses RETURN", { buttons: { 0: true } }, 0],
            ["the right stick", { axes: [0, 0, 0.9, 0.9] }, 0],
            ["the right stick's click", { buttons: { 11: true } }, 0],
        ])("holds the lines for %s, and leaves the System VIA's FIRE buttons alone", (_, pressed, expected) => {
            const processor = {
                keyboardInterface: { keyDownRaw: vi.fn(), keyUpRaw: vi.fn() },
                sysvia: { setGamepadFire: vi.fn() },
                digitalJoystick: { setLines: vi.fn() },
                config: { getGamepads: () => [pressed && compactPad(pressed)] },
            };
            new GamePad(findModel("MasterCompact")).update(processor);
            expect(processor.digitalJoystick.setLines).toHaveBeenCalledWith(expected);
            expect(processor.sysvia.setGamepadFire).not.toHaveBeenCalled();
        });

        it("leaves the System VIA's FIRE buttons alone with a mouse in the joystick's place", () => {
            const processor = {
                keyboardInterface: { keyDownRaw: vi.fn(), keyUpRaw: vi.fn() },
                sysvia: { setGamepadFire: vi.fn() },
                digitalJoystick: null,
                config: { getGamepads: () => [compactPad({ buttons: { 10: true, 11: true } })] },
            };
            new GamePad(findModel("MasterCompact")).update(processor);
            expect(processor.sysvia.setGamepadFire).not.toHaveBeenCalled();
        });
    });
});
