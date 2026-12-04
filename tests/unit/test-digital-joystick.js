import { describe, expect, it } from "vitest";
import { JoystickLines } from "../../src/digital-joystick.js";
import { fake6502 } from "../../src/fake6502.js";
import { findModel } from "../../src/models.js";
import { InputLog } from "../../src/replay.js";
import { ViaRegister } from "./helpers.js";

const { ORB } = ViaRegister;
const JoystickPins = 0x1f;

const compact = () => fake6502(findModel("MasterCompact"));
const joystickPins = (cpu) => cpu.uservia.read(ORB) & JoystickPins;

describe("DigitalJoystick", () => {
    it.each([
        ["FIRE", JoystickLines.fire, 0x01],
        ["left", JoystickLines.left, 0x02],
        ["down", JoystickLines.down, 0x04],
        ["up", JoystickLines.up, 0x08],
        ["right", JoystickLines.right, 0x10],
    ])("pulls the Compact's user VIA line for %s low, as MOS 5.10 reads it", (_, line, pin) => {
        const cpu = compact();
        expect(joystickPins(cpu)).toBe(JoystickPins);
        cpu.digitalJoystick.setLines(line);
        expect(joystickPins(cpu)).toBe(JoystickPins & ~pin);
    });

    it("reads released while held, whatever the host holds", () => {
        const cpu = compact();
        cpu.digitalJoystick.setLines(JoystickLines.left | JoystickLines.fire);
        cpu.digitalJoystick.hold(true);
        expect(joystickPins(cpu)).toBe(JoystickPins);
        cpu.digitalJoystick.hold(false);
        expect(joystickPins(cpu)).toBe(JoystickPins & ~0x03);
    });

    it("records the lines for a replay only when they change", () => {
        const cpu = compact();
        const log = new InputLog(cpu);
        cpu.digitalJoystick.setLines(JoystickLines.up);
        cpu.digitalJoystick.setLines(JoystickLines.up);
        cpu.digitalJoystick.setLines(0);
        expect(log.inputs.map(({ input }) => input)).toEqual([
            { kind: "digitalJoystick", lines: JoystickLines.up },
            { kind: "digitalJoystick", lines: 0 },
        ]);
    });

    it("is fitted to the Compact alone, and an AMX mouse takes its place", () => {
        const fitted = (model, options) => fake6502(findModel(model), options).digitalJoystick !== null;
        expect(["B-DFS1.2", "Master", "Atom", "MasterCompact"].map((model) => fitted(model))).toEqual([
            false,
            false,
            false,
            true,
        ]);
        expect(fitted("MasterCompact", { hasAmxMouse: true })).toBe(false);
    });
});
