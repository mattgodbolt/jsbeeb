// The Master Compact's joystick port, on the user VIA: FIRE, left, down, up and right pull PB0 to PB4 low, as MOS
// 5.10's handleDigitalJoystick reads them.

export const JoystickLines = Object.freeze({ fire: 1, left: 2, down: 4, up: 8, right: 16 });

export class DigitalJoystick {
    constructor() {
        /** @type {import("./replay.js").InputLog | null} */
        this.inputLog = null;
        this.via = null;
        this.lines = 0;
        this.held = false;
    }

    /** @param {import("./via.js").UserVia} via the VIA whose port B the joystick drives */
    connect(via) {
        this.via = via;
    }

    write() {}

    read() {
        return ~(this.held ? 0 : this.lines) & 0xff;
    }

    /** @param {number} lines the JoystickLines held */
    setLines(lines) {
        if (lines === this.lines) return;
        this.lines = lines;
        this.inputLog?.record({ kind: "digitalJoystick", lines });
        this.via.recalculatePortBPins();
    }

    /** @param {boolean} held whether the joystick reads released, whatever the host holds */
    hold(held) {
        this.held = held;
        this.via.recalculatePortBPins();
    }
}
