import { hexbyte } from "../hex.js";
import { decodedPanel, DecodedRegisters, fixed, lit } from "./decoded-registers.js";
import { Centred, StartEdge } from "./panel-layout.js";
import { controlSection, portsSection, TimersSection } from "./via-registers.js";
import { JoystickLines } from "../digital-joystick.js";

const MinPanelSize = { w: 240, h: 120 };
const PortLines = 8;
const FirstPrintable = 0x20;
const LastPrintable = 0x7e;

const JoystickDirections = Object.keys(JoystickLines);

/** @returns {import("./via-registers.js").ViaWiring} the wiring, with CB1 and CB2 on the port that port B is */
function wiring(port) {
    return {
        ca1: {
            name: "CA1",
            wiring: "printer ack",
            title: "the printer's acknowledge, pulsed low as it takes each character",
        },
        ca2: {
            name: "CA2",
            wiring: "printer strobe",
            title: "the printer's strobe, pulsed low to hand it a character",
        },
        cb1: { name: "CB1", wiring: port, title: `a control line on the ${port}` },
        cb2: { name: "CB2", wiring: port, title: `a control line on the ${port}` },
        t1: "Timer 1 has reached zero",
    };
}

function decodePrinterData(pins) {
    const printable = pins >= FirstPrintable && pins <= LastPrintable;
    const char = printable ? `"${String.fromCharCode(pins)}"` : `&${hexbyte(pins)}`;
    return [fixed(`data ${char}`, "PA0-PA7: the character on the printer's data lines")];
}

function portLine(pins, ddrb, bit, where) {
    const mask = 1 << bit;
    const direction = ddrb & mask ? "an output, driven" : "an input, read";
    const level = pins & mask ? "high" : "low";
    return lit(`PB${bit}`, `PB${bit} ${where}: ${direction} ${level}`, pins & mask);
}

/** Each of port B's lines, most significant first, lit while high. */
function decodePortLines(where) {
    return (pins, { ddrb }) => {
        const lines = [];
        for (let bit = PortLines - 1; bit >= 0; --bit) lines.push(portLine(pins, ddrb, bit, where));
        return lines;
    };
}

/**
 * The Compact's port B, most significant first: the lines above the joystick port's lit while high, and the port's
 * own named as the joystick's and lit while pressed, or with a mouse in its place lit while high.
 */
function decodeJoystickPort(named) {
    return (pins, { ddrb }) => {
        const lines = [];
        for (let bit = PortLines - 1; bit >= JoystickDirections.length; --bit)
            lines.push(portLine(pins, ddrb, bit, "not on the joystick port"));
        for (let bit = JoystickDirections.length - 1; bit >= 0; --bit) {
            const name = JoystickDirections[bit];
            lines.push(
                named
                    ? lit(name, `PB${bit}, active low: the joystick's ${name}`, !(pins & (1 << bit)))
                    : portLine(pins, ddrb, bit, "on the joystick port"),
            );
        }
        return lines;
    };
}

function sections({ model, digitalJoystick }) {
    const port = model.hasDigitalJoystick ? "joystick port" : "user port";
    return {
        ports: portsSection({
            a: { title: "Port A's lines: the printer's data", decode: decodePrinterData },
            b: {
                title: `Port B's lines: the ${port}`,
                decode: model.hasDigitalJoystick
                    ? decodeJoystickPort(!!digitalJoystick)
                    : decodePortLines(`on the ${port}`),
            },
        }),
        control: controlSection(wiring(port)),
    };
}

/**
 * A floating panel showing the user VIA decoded: the printer on port A, and on port B the user port, or the Compact's
 * joystick port (its joystick's lines named, or a mouse's shown as plain lines).
 */
export class UserViaPanel {
    /** Whether the machine has a user VIA to show: the Atom's CPU carries one it never wires up. */
    static fits(cpu) {
        return !cpu.model.isAtom;
    }

    /**
     * @param {object} options
     * @param {import("../6502.js").Cpu6502} options.cpu
     * @param {import("./floating-panel.js").PanelArrangement} options.arrangement
     */
    constructor({ cpu, arrangement }) {
        this._via = cpu.uservia;
        const { floating, body, part } = decodedPanel({
            id: "uservia",
            title: "User VIA",
            feature: "user_via",
            place: () => ({ x: Centred, y: StartEdge }),
            minSize: MinPanelSize,
            arrangement,
            draw: () => this.update(),
        });
        this.floating = floating;
        body.innerHTML = `<div class="uservia-ports"></div><div class="uservia-control"></div>`;
        const { ports, control } = sections(cpu);
        this._registers = [
            new DecodedRegisters(part("uservia-ports"), [ports, TimersSection]),
            new DecodedRegisters(part("uservia-control"), [control]),
        ];
        this.update();
    }

    update() {
        const state = this._via.inspect();
        for (const registers of this._registers) registers.update(state);
    }
}
