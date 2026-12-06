import { describe, expect, it } from "vitest";
import { AmxButtons, AmxMouse, AmxWiring, CompactMouseWiring } from "../../src/amx-mouse.js";
import { UserVia } from "../../src/via.js";
import { Scheduler } from "../../src/scheduler.js";
import { fake6502 } from "../../src/fake6502.js";
import { findModel } from "../../src/models.js";
import { expectSnapshotRoundTrips } from "../helpers/snapshot-round-trip.js";
import { ViaRegister } from "./helpers.js";

const { ORB, PCR, IFR } = ViaRegister;
const Cb1Int = 0x10;
const Cb2Int = 0x08;
const PcrCb1Cb2Rising = 0x50;
const StepsPerCount = 4;
const DriverPollTicks = 50;
const OneSecondTicks = 2_000_000;
const TicksPerMillisecond = 2000;
// AMX Design's handler writes the flags to IFR to clear them, then reads port B.
const ClearToReadTicks = 20;

const Wirings = [
    ["the AMX mouse on the user port", AmxWiring, { x2: 0x01, y2: 0x04, left: 0x20, middle: 0x40, right: 0x80 }],
    [
        "the Compact's mouse on its joystick port",
        CompactMouseWiring,
        { x2: 0x08, y2: 0x10, left: 0x01, middle: 0x02, right: 0x04 },
    ],
];

const [, , AmxLines] = Wirings[0];
const [, , CompactLines] = Wirings[1];

/** @param {object} lines the port B lines the test expects the mouse's X2, Y2 and buttons on */
function fittedMouse(wiring = AmxWiring, lines = AmxLines) {
    const scheduler = new Scheduler();
    const mouse = new AmxMouse(scheduler, wiring);
    const via = new UserVia({ interrupt: 0 }, scheduler, mouse);
    mouse.connect(via);
    return { scheduler, mouse, via, lines };
}

/**
 * Software reading the mouse as J.G. Harston's driver does, polling rather than taking the interrupt: each CB1 or CB2
 * flag is a count, its direction the X2 or Y2 line as port B is read to clear it. `clearingFirst` clears the flags
 * through IFR before reading port B, as AMX Design's handler does.
 */
function runDriver({ scheduler, via, lines }, ticks, { clearingFirst = false } = {}) {
    const { x2: X2, y2: Y2 } = lines;
    const seen = { x: 0, y: 0, axes: "", xDirections: new Set(), yDirections: new Set(), bothAtOnce: false };
    for (let ran = 0; ran < ticks; ran += DriverPollTicks) {
        scheduler.polltime(DriverPollTicks);
        const flags = via.read(IFR) & (Cb1Int | Cb2Int);
        if (!flags) continue;
        if (clearingFirst) {
            via.write(IFR, flags);
            scheduler.polltime(ClearToReadTicks);
        }
        const pins = via.read(ORB);
        seen.bothAtOnce ||= flags === (Cb1Int | Cb2Int);
        if (flags & Cb1Int) {
            seen.x += pins & X2 ? 1 : -1;
            seen.axes += "x";
            seen.xDirections.add(!!(pins & X2));
        }
        if (flags & Cb2Int) {
            seen.y += pins & Y2 ? 1 : -1;
            seen.axes += "y";
            seen.yDirections.add(!!(pins & Y2));
        }
    }
    return seen;
}

describe("AmxMouse", () => {
    describe.each(Wirings)("wired as %s", (_, wiring, lines) => {
        const buttonLines = lines.left | lines.middle | lines.right;

        it.each([
            ["right", [[40, 0]], 10, 0],
            ["left", [[-40, 0]], -10, 0],
            ["up", [[0, 40]], 0, 10],
            ["down", [[0, -40]], 0, -10],
            ["diagonally", [[40, -24]], 10, -6],
            [
                "there and back",
                [
                    [16, 16],
                    [-16, -16],
                ],
                0,
                0,
            ],
            ["in many small moves", Array(20).fill([2, -2]), 10, -10],
        ])("counts once per four steps moving %s, never flagging CB1 and CB2 together", (_, moves, x, y) => {
            const machine = fittedMouse(wiring, lines);
            for (const [dx, dy] of moves) machine.mouse.move(dx, dy);
            const seen = runDriver(machine, OneSecondTicks);
            expect({ x: seen.x, y: seen.y, bothAtOnce: seen.bothAtOnce }).toEqual({ x, y, bothAtOnce: false });
        });

        it.each([
            ["falling", 0, 1, true],
            ["falling", 0, -1, false],
            ["rising", PcrCb1Cb2Rising, 1, false],
            ["rising", PcrCb1Cb2Rising, -1, true],
        ])("puts the direction line at the same level for every %s edge of a move %d", (_, pcr, sign, high) => {
            const machine = fittedMouse(wiring, lines);
            machine.via.write(PCR, pcr);
            machine.mouse.move(sign * StepsPerCount * 5, sign * StepsPerCount * 5);
            const { xDirections, yDirections } = runDriver(machine, OneSecondTicks);
            expect({ x: [...xDirections], y: [...yDirections] }).toEqual({ x: [high], y: [high] });
        });

        it.each([
            ["no button", 0, []],
            ["left", AmxButtons.left, ["left"]],
            ["middle", AmxButtons.middle, ["middle"]],
            ["right", AmxButtons.right, ["right"]],
            ["left and right", AmxButtons.left | AmxButtons.right, ["left", "right"]],
        ])("pulls port B low for %s", (_, buttons, pressed) => {
            const { mouse, via } = fittedMouse(wiring, lines);
            mouse.setButtons(buttons);
            const low = pressed.reduce((pins, button) => pins | lines[button], 0);
            expect(via.read(ORB) & buttonLines).toBe(buttonLines & ~low);
        });

        it("sits still with its buttons up while held, whatever the host does", () => {
            const machine = fittedMouse(wiring, lines);
            const { mouse, via } = machine;
            mouse.hold(true);
            mouse.setButtons(AmxButtons.left);
            mouse.move(40, 40);
            expect(via.read(ORB) & buttonLines).toBe(buttonLines);
            expect(runDriver(machine, OneSecondTicks)).toMatchObject({ x: 0, y: 0 });
            mouse.hold(false);
            expect(via.read(ORB) & buttonLines).toBe(buttonLines & ~lines.left);
        });
    });

    it("takes turns between the axes on a diagonal", () => {
        const machine = fittedMouse();
        machine.mouse.move(24, 24);
        expect(runDriver(machine, OneSecondTicks).axes).toBe("xy".repeat(6));
    });

    it.each([
        ["keeps", "a moment", 2 * TicksPerMillisecond, 10],
        ["drops", "longer, as no software is reading it,", OneSecondTicks, 1],
    ])("%s the rest of a move while the flags stay set for %s", (_, __, waitTicks, counts) => {
        const machine = fittedMouse();
        machine.mouse.move(40, 0);
        machine.scheduler.polltime(waitTicks);
        expect(machine.via.read(IFR) & Cb1Int).toBe(Cb1Int);
        expect(runDriver(machine, OneSecondTicks).x).toBe(counts);
    });

    it("leaves the direction lines alone for a step after the flags clear, for a driver that reads them after", () => {
        const machine = fittedMouse();
        machine.mouse.move(-400, 0);
        expect(runDriver(machine, OneSecondTicks, { clearingFirst: true }).x).toBe(-100);
    });

    it("is fitted to a BBC's user port, or the Compact's joystick port, but not to an Atom", () => {
        const fitted = (model) => fake6502(findModel(model), { hasAmxMouse: true }).amxMouse;
        expect(["B-DFS1.2", "Master", "MasterCompact", "Atom"].map((model) => fitted(model)?.wiring ?? null)).toEqual([
            AmxWiring,
            AmxWiring,
            CompactMouseWiring,
            null,
        ]);
        const linesLowWithLeftButton = (model) => {
            const cpu = fake6502(findModel(model), { hasAmxMouse: true });
            cpu.amxMouse.setButtons(AmxButtons.left);
            return ~cpu.uservia.read(ORB) & 0xff;
        };
        const lowAtRest = ({ x2, y2, left }) => x2 | y2 | left;
        expect([linesLowWithLeftButton("B-DFS1.2"), linesLowWithLeftButton("MasterCompact")]).toEqual([
            lowAtRest(AmxLines),
            lowAtRest(CompactLines),
        ]);
    });

    it("forgets a move under way as the machine powers on", () => {
        const cpu = fake6502(findModel("B-DFS1.2"), { hasAmxMouse: true });
        cpu.amxMouse.move(40, 40);
        cpu.resetPeripherals();
        expect(cpu.amxMouse.snapshotState()).toMatchObject({ x: { pending: 0 }, y: { pending: 0 } });
    });

    it("snapshots a move part way through", async () => {
        let scheduler;
        await expectSnapshotRoundTrips(
            () => {
                const machine = fittedMouse();
                scheduler = machine.scheduler;
                return machine.mouse;
            },
            (mouse) => {
                mouse.move(9, -7);
                scheduler.polltime(TicksPerMillisecond);
            },
        );
    });
});
