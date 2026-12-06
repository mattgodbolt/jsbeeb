import { afterEach, describe, expect, it, vi } from "vitest";

import { finished, ReplayHistory, snapshotCycle, Unrepeated } from "../../src/replay.js";
import { recentInstructions } from "../../src/instruction-trace.js";
import { cycleCount } from "../../src/lockstep.js";
import { PagedView } from "../../src/paging.js";
import { createSnapshot, restoreSnapshot, snapshotFromJSON, snapshotToJSON } from "../../src/snapshot.js";
import { Video } from "../../src/video.js";
import { AtomSoundChip, SoundChip } from "../../src/soundchip.js";
import { keyCodes } from "../../src/keymap.js";
import { bootedTestMachine, mode7Text } from "./helpers.js";
import { singleStep } from "../helpers/single-step.js";
import { previewFrame } from "../../src/web/rewind-thumbnail.js";
import { WFNFile } from "../../src/mmc.js";
import { NoReplayHooks } from "../../src/6502.js";
import { AmxButtons } from "../../src/amx-mouse.js";
import { JoystickLines } from "../../src/digital-joystick.js";

const FbWidth = 1024;
const FbHeight = 768;
const KeyHoldSeconds = 0.05;
const CatalogueSeconds = 2;
const AroundAnInputSeconds = 0.1;
// Far enough into typing a line that the typist has a key down, on a BBC or an Atom.
const IntoTypingSeconds = 0.06;
// Half a blink of the cursor, so that the picture differs from one snapshot to the next.
const CursorBlinkSeconds = 0.3;
const ClockAtRecording = Date.UTC(2026, 9, 31, 12, 0, 0);
const ClockAtReplay = ClockAtRecording + 10 * 1000;
const WaitThenCatalogue = ["10 A=GET", "20 *CAT"];
const WaitThenClockAndCatalogue = ["10 A=GET", "20 T$=TIME$", "30 *CAT"];
const FirstSettingsCmosAddress = 14;
const LastCmosAddress = 63;
const CmosWrites = 1000;
// OSBYTE &A2 writes CMOS RAM, its X counting from the first settings byte.
const WriteCmosRepeatedly = [
    `10 FOR I%=1 TO ${CmosWrites}`,
    `20 A%=&A2:X%=${LastCmosAddress - FirstSettingsCmosAddress}:Y%=I%:CALL &FFF4`,
    `25 IF I%=${CmosWrites / 2} THEN TIME$="Fri,01 Mar 2024.12:34:56"`,
    "30 NEXT",
    "40 A=GET",
];
// Waits in the OS's OSRDCH for a key, then prints.
const AtomWaitThenPrint = ["10 LINK #FFE3", '20 P."DONE"'];
const ScratchAddress = 0x3000;
const AtomTextScreen = 0x8000;
const AtomTextScreenBytes = 512;
const AtomTextColumns = 32;
const AtomLetterOffset = 0x40;
const AdcFullScale = 0xffff;
// JSR OSWRCH; JMP &3000, printing whatever A holds for ever.
const PrintForever = [0x20, 0xee, 0xff, 0x4c, 0x00, 0x30];
const Oswrch = 0xffee;
const IrqVector = 0xfffe;
const StepsInside = 3;
const TimerNops = 8;
const MovedStack = 0xe0;
const Irq1v = 0x0204;
const HandlerAddress = 0x3100;
// LDA &FC; RTI: the OS's IRQ entry keeps A in &FC. Its source left alone, the interrupt is taken again at once.
const ReturnLeavingInterrupt = [0xa5, 0xfc, 0x40];
const LoopJump = ScratchAddress + 3;
const TextCursorX = 0x0318;
const ForwardWindows = 3;
const ForwardWindowSeconds = 0.007;
// More than the newest stretch holds, so that a trace reaches into an older one.
const TraceEntries = 6000;
// Away from the program and anything else the tests run.
const UnloggedAddress = 0x3200;
// Channel 1 rising in pitch, a note every twentieth of a second, for ever.
const RisingTone = ["10 FOR P%=1 TO 255 STEP 8:SOUND 1,-15,P%,1:NEXT:GOTO 10", "RUN"];
const ChannelZeroLoudest = 0x90;
const SeekTracks = 10;
const SeekStepMs = 6;
const AtomPauseThenSaveToTheCard = ["10 F.I=1TO50;WAIT;N.", '20 *SAVE "NEW" 2900 2A00'];

async function booted(model, options) {
    const isAtom = model === "Atom";
    // The sound chip as the page builds it, its sound rendered elsewhere from its events.
    const onEvent = () => {};
    const machine = await bootedTestMachine(model, {
        video: new Video(false, FbWidth * FbHeight, () => {}, { isAtom }),
        soundChip: isAtom ? new AtomSoundChip(null, { onEvent }) : new SoundChip(null, { onEvent }),
        ...options,
    });
    if (!isAtom) await machine.loadDisc("discs/bcdtest.ssd");
    return machine;
}

/** A booted machine running BASIC's `lines`, waiting for a key. */
async function waitingIn(model, lines) {
    const machine = await booted(model);
    for (const line of [...lines, "RUN"]) await machine.type(line);
    await machine.runUntilInput();
    return machine;
}

const seconds = (machine, count) => machine.runFor(count * machine.model.cyclesPerSecond);

async function printingForever(model) {
    const machine = await booted(model);
    PrintForever.forEach((byte, i) => machine.writebyte(ScratchAddress + i, byte));
    await machine.type("A%=88:CALL &3000");
    return machine;
}

async function pressA(machine) {
    machine.keyDown(keyCodes.A);
    await seconds(machine, KeyHoldSeconds);
    machine.keyUp(keyCodes.A);
}

function historyFromHere(machine) {
    const history = new ReplayHistory(machine.processor);
    history.taken(machine.processor.snapshotState(), null);
    return history;
}

const machineNow = (machine) => ({
    state: snapshotToJSON(machine.processor.snapshotState()),
    keyboard: machine.processor.keyboardInterface.keyboardState(),
    picture: machine.processor.video.fb32.slice(),
});

/** Steps back and forward again, expecting to end exactly where it started. */
async function expectBackAndForthLandsWhereItWas(machine, history) {
    const cpu = machine.processor;
    singleStep(cpu);
    const before = machineNow(machine);
    expect(history.stepBack(false)).toBeNull();
    expect(machineNow(machine)).not.toEqual(before);
    singleStep(cpu);
    expect(machineNow(machine)).toEqual(before);
}

// An analogue source that reads differently every time.
function driftingSource() {
    let value = 0;
    return {
        getValue: () => (value = (value + 0x1234) & AdcFullScale),
        dispose: () => {},
    };
}

afterEach(() => vi.restoreAllMocks());

// The Atom's screen holds its letters as the 6847 draws them, A as 1. Only a line printed starts a row: the
// program's listing has the text too, after its line number.
const atomPrinted = (machine, text) => {
    const codes = [...text].map((char) => char.charCodeAt(0) - AtomLetterOffset);
    return Array.from({ length: AtomTextScreenBytes / AtomTextColumns }, (_, row) => row * AtomTextColumns).some(
        (start) => codes.every((code, i) => machine.readbyte(AtomTextScreen + start + i) === code),
    );
};
const catalogued = (machine) => mode7Text(machine).includes("Drive 0");

// What each runs once a key is pressed: on the B a disc access, on the Master its clock read too, and on the Atom a
// line printed. Only the BBCs read the FIRE buttons and the analogue port, and take the AMX mouse.
describe.each([
    ["a B", "B-DFS1.2", WaitThenCatalogue, catalogued, true],
    ["a Master", "Master", WaitThenClockAndCatalogue, catalogued, true],
    ["an Atom", "Atom", AtomWaitThenPrint, (machine) => atomPrinted(machine, "DONE"), false],
])("Stepping back on %s", (_, model, program, ran, readsBbcInputs) => {
    it("then forward again ends where it began, replaying a key press and what it set running", async () => {
        vi.spyOn(Date, "now").mockReturnValue(ClockAtRecording);
        const machine = await waitingIn(model, program);
        const history = historyFromHere(machine);
        expect(ran(machine)).toBe(false);
        await pressA(machine);
        await seconds(machine, CatalogueSeconds);
        expect(ran(machine)).toBe(true);
        Date.now.mockReturnValue(ClockAtReplay);
        await expectBackAndForthLandsWhereItWas(machine, history);
    });

    it.each([
        ["BREAK", (cpu) => cpu.setReset(true), (cpu) => cpu.setReset(false)],
        [
            "a soft reset",
            (cpu) => {
                cpu.inputLog.record({ kind: "reset" });
                cpu.reset(false);
            },
            () => {},
        ],
        ...(readsBbcInputs
            ? [
                  ["the gamepad's FIRE", (cpu) => cpu.sysvia.setGamepadFire(true, false), () => {}],
                  ["the mouse's FIRE", (cpu) => cpu.sysvia.setJoystickButton(0, true), () => {}],
                  [
                      "the analogue port's reads",
                      (cpu) => cpu.adconverter.setChannelSource(0, driftingSource()),
                      () => {},
                  ],
                  ["the AMX mouse's movement", (cpu) => cpu.amxMouse.move(40, -24), () => {}],
                  [
                      "the AMX mouse's buttons",
                      (cpu) => cpu.amxMouse.setButtons(AmxButtons.left | AmxButtons.right),
                      (cpu) => cpu.amxMouse.setButtons(0),
                  ],
              ]
            : []),
        [
            "a byte edited in the memory panel",
            (cpu) => {
                cpu.inputLog.record({ kind: "write", address: ScratchAddress, value: 0x42 });
                cpu.writemem(ScratchAddress, 0x42);
            },
            () => {},
        ],
    ])("replays %s exactly", async (_, press, release) => {
        const machine = await booted(model, { hasAmxMouse: readsBbcInputs });
        const cpu = machine.processor;
        const history = historyFromHere(machine);
        await seconds(machine, AroundAnInputSeconds);
        press(cpu);
        await seconds(machine, AroundAnInputSeconds);
        release(cpu);
        await seconds(machine, AroundAnInputSeconds);
        await expectBackAndForthLandsWhereItWas(machine, history);
    });

    it.each([
        ["across a typed line", false],
        ["from a snapshot taken while a typed key is down", true],
    ])("replays %s exactly", async (_, snapshotWhileDown) => {
        const machine = await booted(model);
        const cpu = machine.processor;
        const history = historyFromHere(machine);
        machine.typist.type(machine.model.stringToKeys("REM\n"), false);
        await seconds(machine, IntoTypingSeconds);
        if (snapshotWhileDown) {
            expect(cpu.keyboardInterface.hasAnyKeyDown()).toBe(true);
            history.taken(cpu.snapshotState(), null);
        }
        while (machine.typist.isTyping) await seconds(machine, IntoTypingSeconds);
        await seconds(machine, AroundAnInputSeconds);
        await expectBackAndForthLandsWhereItWas(machine, history);
    });

    it("records a key pressed from an instruction hook, which runs between instructions", async () => {
        const machine = await booted(model);
        const cpu = machine.processor;
        historyFromHere(machine);
        const hook = cpu.debugInstruction.add(() => {
            hook.remove();
            cpu.keyboardInterface.keyDownRaw(machine.model.keys.SHIFT);
        });
        await seconds(machine, AroundAnInputSeconds);
        expect(cpu.inputLog.inputs.map(({ input, refusal }) => input?.kind ?? refusal)).toEqual(["keyboard"]);
    });

    it("records a key pressed from an instruction hook that runs on resuming from a stop", async () => {
        const machine = await booted(model);
        const cpu = machine.processor;
        historyFromHere(machine);
        const breakpoint = cpu.debugInstruction.add(() => true);
        expect(await machine.runFor(cpu.model.cyclesPerSecond)).toBe(true);
        breakpoint.remove();
        const hook = cpu.debugInstruction.add(() => {
            hook.remove();
            cpu.keyboardInterface.keyDownRaw(machine.model.keys.SHIFT);
        });
        await seconds(machine, AroundAnInputSeconds);
        expect(cpu.inputLog.inputs.map(({ input, refusal }) => input?.kind ?? refusal)).toEqual(["keyboard"]);
    });

    it("refuses nothing when a reset ends a paste", async () => {
        const machine = await booted(model);
        historyFromHere(machine);
        const { inputLog } = machine.processor;
        machine.typist.type(machine.model.stringToKeys("REM\n"), false);
        await seconds(machine, IntoTypingSeconds);
        machine.reset(false);
        await seconds(machine, AroundAnInputSeconds);
        expect(machine.typist.isTyping).toBe(false);
        expect(inputLog.inputs.filter(({ refusal }) => refusal)).toEqual([]);
    });

    it("changes the key before a breakpoint stops in the same instruction, and only once", async () => {
        const machine = await booted(model);
        const cpu = machine.processor;
        const toggles = vi.spyOn(cpu.keyboardInterface, "keyToggleRaw");
        const gapCycles = (machine.model.pasteReleaseGapMs * cpu.peripheralCyclesPerSecond) / 1000;
        const dueEpoch = cpu.scheduler.epoch + gapCycles;
        const breakpoint = cpu.debugInstruction.add(() => cpu.scheduler.epoch >= dueEpoch);
        machine.typist.type(machine.model.stringToKeys("A"), false);
        expect(await machine.runFor(IntoTypingSeconds * cpu.model.cyclesPerSecond)).toBe(true);
        expect(toggles).toHaveBeenCalledTimes(1);
        breakpoint.remove();
        while (machine.typist.isTyping) await seconds(machine, IntoTypingSeconds);
        expect(toggles).toHaveBeenCalledTimes(2);
    });

    it("starts from the keys held at a snapshot taken after they went down, once older inputs are folded away", async () => {
        const machine = await booted(model);
        const cpu = machine.processor;
        const history = historyFromHere(machine);
        const [oldest] = history.snapshots();
        machine.keyDown(keyCodes.SHIFT_LEFT);
        await seconds(machine, AroundAnInputSeconds);
        history.taken(cpu.snapshotState(), oldest);
        history.trim();
        await seconds(machine, AroundAnInputSeconds);
        machine.keyUp(keyCodes.SHIFT_LEFT);
        await seconds(machine, AroundAnInputSeconds);
        await expectBackAndForthLandsWhereItWas(machine, history);
    });

    it("forgets the future it stepped back from, so a different one replays exactly", async () => {
        const machine = await waitingIn(model, program);
        const history = historyFromHere(machine);
        await seconds(machine, AroundAnInputSeconds);
        await pressA(machine);
        await seconds(machine, AroundAnInputSeconds);
        expect(history.stepBack(false)).toBeNull();
        await seconds(machine, AroundAnInputSeconds);
        await expectBackAndForthLandsWhereItWas(machine, history);
    });

    it("lets go where it lands of a key let go of while stopped", async () => {
        const machine = await booted(model);
        const history = historyFromHere(machine);
        machine.keyDown(keyCodes.A);
        await seconds(machine, AroundAnInputSeconds);
        singleStep(machine.processor);
        machine.keyUp(keyCodes.A);
        const letGo = machine.processor.keyboardInterface.keyboardState();
        expect(history.stepBack(false)).toBeNull();
        expect(machine.processor.keyboardInterface.keyboardState()).toEqual(letGo);
    });

    it("starts afresh from a hard reset, never replaying from a snapshot taken before it", async () => {
        const machine = await booted(model);
        const cpu = machine.processor;
        const history = historyFromHere(machine);
        const [beforeReset] = history.snapshots();
        machine.reset(true);
        await seconds(machine, AroundAnInputSeconds);
        history.taken(cpu.snapshotState(), null);
        const resetAt = machine.elapsedCycles;
        await machine.runFor(
            snapshotCycle(cpu, beforeReset) - resetAt + machine.model.cyclesPerSecond * AroundAnInputSeconds,
        );
        await expectBackAndForthLandsWhereItWas(machine, history);
    });

    it.each([
        [
            "a key pressed part way through an instruction",
            async (machine) => {
                const cpu = machine.processor;
                cpu.scheduler.newTask(() => cpu.keyboardInterface.keyDownRaw(machine.model.keys.SHIFT)).schedule(1);
                await seconds(machine, AroundAnInputSeconds);
            },
            /part way through an instruction/,
        ],
        [
            "a change the log never saw",
            async (machine) => {
                await seconds(machine, AroundAnInputSeconds);
                machine.writebyte(ScratchAddress, 0x42);
            },
            /could not repeat/,
        ],
    ])("refuses to step back across %s, leaving the machine and its picture alone", async (_, change, why) => {
        const machine = await booted(model);
        const history = historyFromHere(machine);
        await change(machine);
        singleStep(machine.processor);
        const painted = vi.fn();
        machine.processor.video.paint_ext = painted;
        const before = machineNow(machine);
        expect(history.stepBack(false)).toMatch(why);
        expect(machineNow(machine)).toEqual(before);
        expect(painted).not.toHaveBeenCalled();
    });

    it("searches several stretches for a write nothing made, painting none of them, leaving the machine and its picture alone", async () => {
        const machine = await booted(model);
        const history = historyFromHere(machine);
        await seconds(machine, CursorBlinkSeconds);
        history.taken(machine.processor.snapshotState(), null);
        await seconds(machine, CursorBlinkSeconds);
        const { video } = machine.processor;
        const painted = vi.fn();
        video.paint_ext = painted;
        const before = machineNow(machine);
        const { write, stoppedBy } = finished(history.lastWrite(ScratchAddress, PagedView));
        expect([write, stoppedBy]).toEqual([null, null]);
        expect(machineNow(machine)).toEqual(before);
        expect(painted).not.toHaveBeenCalled();
        expect(video.paint_ext).toBe(painted);
    });
});

describe.each([
    ["a B", "B-DFS1.2"],
    ["a Master", "Master"],
])("Stepping back out on %s", (_, model) => {
    it.each([
        ["the OS's write character call", () => Oswrch, 1, () => {}],
        ["an interrupt handler", (machine) => machine.readword(IrqVector), 1, () => {}],
        [
            "an interrupt handler, taken again as it returns",
            (machine) => machine.readword(IrqVector),
            2,
            (machine) => {
                ReturnLeavingInterrupt.forEach((byte, i) => machine.writebyte(HandlerAddress + i, byte));
                machine.writebyte(Irq1v, HandlerAddress & 0xff);
                machine.writebyte(Irq1v + 1, HandlerAddress >> 8);
            },
        ],
    ])("lands where one step on enters %s, from inside it", async (_, entryOf, entries, set) => {
        const machine = await printingForever(model);
        set(machine);
        const history = historyFromHere(machine);
        const entry = entryOf(machine);
        let entered;
        for (let i = 0; i < entries; i++) {
            await machine.runUntilAddress(entry, 1);
            entered = machine.elapsedCycles;
            singleStep(machine.processor);
        }
        for (let i = 1; i < StepsInside; i++) singleStep(machine.processor);
        expect(finished(history.stepBackOut())).toBeNull();
        expect(machine.elapsedCycles).toBeLessThan(entered);
        singleStep(machine.processor);
        expect([machine.processor.pc, machine.elapsedCycles]).toEqual([entry, entered]);
    });

    it("searches several stretches for a call made before them, painting none of them, leaving the machine and its picture alone", async () => {
        const machine = await printingForever(model);
        const history = historyFromHere(machine);
        await seconds(machine, CursorBlinkSeconds);
        history.taken(machine.processor.snapshotState(), null);
        await seconds(machine, CursorBlinkSeconds);
        await machine.runUntilAddress(ScratchAddress + PrintForever.length - 3, 1);
        const { video } = machine.processor;
        const painted = vi.fn();
        video.paint_ext = painted;
        const before = machineNow(machine);
        expect(finished(history.stepBackOut())).toMatch(/as far back as the history goes/);
        expect(machineNow(machine)).toEqual(before);
        expect(painted).not.toHaveBeenCalled();
    });
});

describe.each([
    ["a B", "B-DFS1.2"],
    ["a Master", "Master"],
])("Finding the call stack on %s", (_, model) => {
    it.each([
        [
            "from inside the OS's write character call, out to BASIC's CALL in its own bank",
            async (machine) => {
                await machine.runUntilAddress(Oswrch, 1);
                for (let i = 1; i < StepsInside; i++) singleStep(machine.processor);
            },
            (frames, machine) => {
                expect(frames).toContainEqual(
                    expect.objectContaining({ kind: "JSR", site: ScratchAddress, routine: Oswrch }),
                );
                expect(frames.at(-1).routineBank).toBe(machine.processor.pagedBank);
            },
        ],
        [
            "from inside an interrupt handler",
            async (machine) => {
                await machine.runUntilAddress(machine.readword(IrqVector), 1);
                singleStep(machine.processor);
            },
            ([innermost], machine) =>
                expect(innermost).toMatchObject({ kind: "IRQ", routine: machine.readword(IrqVector) }),
        ],
    ])("%s, painting none of it, leaving the machine and its picture alone", async (_, stop, expectFrames) => {
        const machine = await booted(model);
        PrintForever.forEach((byte, i) => machine.writebyte(ScratchAddress + i, byte));
        const history = historyFromHere(machine);
        await machine.type("A%=88:CALL &3000");
        history.taken(machine.processor.snapshotState(), null);
        await seconds(machine, CursorBlinkSeconds);
        await stop(machine);
        const { video } = machine.processor;
        const painted = vi.fn();
        video.paint_ext = painted;
        const before = machineNow(machine);
        const { frames, accounted } = finished(history.callStack());
        expect(accounted).toBe(true);
        expectFrames(frames, machine);
        expect(machineNow(machine)).toEqual(before);
        expect(painted).not.toHaveBeenCalled();
    });

    it("goes back no further than a TXS an interrupt was taken straight after", async () => {
        const machine = await booted(model);
        // CLI's effect waits an instruction, so the User VIA timer's interrupt, set going under SEI, comes straight
        // after the TXS.
        const timerSoon = [0xa9, 0xc0, 0x8d, 0x6e, 0xfe, 0xa9, 0x02, 0x8d, 0x64, 0xfe, 0xa9, 0x00, 0x8d, 0x65, 0xfe];
        const txsAt = ScratchAddress + 1 + timerSoon.length + TimerNops + 3;
        const code = [0x78, ...timerSoon, ...Array(TimerNops).fill(0xea), 0xa2, MovedStack, 0x58, 0x9a];
        [...code, 0x4c, (txsAt + 1) & 0xff, (txsAt + 1) >> 8].forEach((byte, i) =>
            machine.writebyte(ScratchAddress + i, byte),
        );
        const history = historyFromHere(machine);
        await machine.type("CALL &3000");
        await machine.runUntilAddress(machine.readword(IrqVector), 1);
        singleStep(machine.processor);
        const { frames, txsAt: movedBy } = finished(history.callStack());
        expect([frames.at(-1), movedBy]).toEqual([expect.objectContaining({ kind: "IRQ", site: txsAt + 1 }), txsAt]);
    });
});

describe("Reverse continuing", () => {
    it.each([
        ["an instruction breakpoint", { kind: "execute", start: Oswrch }],
        ["a write watch", { kind: "write", start: TextCursorX }],
        ["a read watch on data", { kind: "read", start: TextCursorX }],
        ["a read watch on an opcode, which the CPU reads just before running it", { kind: "read", start: LoopJump }],
        ["an IRQ breakpoint", { kind: "irq" }],
        ["a vsync breakpoint", { kind: "vsync" }],
    ])("stops, newest first, everywhere a run forward stopped at %s", async (_, breakpoint) => {
        const machine = await printingForever("B-DFS1.2");
        const cpu = machine.processor;
        const history = new ReplayHistory(cpu);
        cpu.breakpoints.add(breakpoint);
        cpu.breakpoints.add({ ...breakpoint, action: "log" });
        const stops = [];
        for (let window = 0; window < ForwardWindows; window++) {
            history.taken(cpu.snapshotState(), null);
            const end = machine.elapsedCycles + ForwardWindowSeconds * machine.model.cyclesPerSecond;
            while (machine.elapsedCycles < end) {
                if (await machine.runFor(end - machine.elapsedCycles)) stops.push([cpu.pc, machine.elapsedCycles]);
            }
        }
        expect(stops).not.toEqual([]);
        const hits = cpu.breakpoints.list().map(({ hits }) => hits);
        const told = vi.fn();
        cpu.breakpoints.onHit(told);
        for (const stop of stops.reverse()) {
            expect(finished(history.reverseContinue())).toBeNull();
            expect([cpu.pc, machine.elapsedCycles]).toEqual(stop);
        }
        const painted = vi.fn();
        cpu.video.paint_ext = painted;
        expect(finished(history.reverseContinue())).toMatch(
            /found no breakpoint or watch hit .* as far back as the history goes/,
        );
        expect([cpu.breakpoints.list().map(({ hits }) => hits), told.mock.calls]).toEqual([hits, []]);
        expect(painted).not.toHaveBeenCalled();
    });

    it("finds no vsync start where an older window begins inside a vsync a newer window ends outside", async () => {
        const machine = await printingForever("B-DFS1.2");
        const cpu = machine.processor;
        const history = new ReplayHistory(cpu);
        const vsync = cpu.breakpoints.add({ kind: "vsync" });
        await machine.runFor(machine.model.cyclesPerSecond);
        cpu.breakpoints.remove(vsync);
        singleStep(cpu);
        expect(cpu.video.beamPosition().inVSync).toBe(true);
        for (let window = 0; window < 2; window++) {
            history.taken(cpu.snapshotState(), null);
            await seconds(machine, ForwardWindowSeconds);
        }
        cpu.breakpoints.add({ kind: "vsync" });
        expect(finished(history.reverseContinue())).toMatch(/found no breakpoint or watch hit/);
    });
});

describe.each([
    ["a B", "B-DFS1.2"],
    ["a Master", "Master"],
])("Tracing on %s", (_, model) => {
    /** What the machine runs from here on, as a trace of it should give it. */
    function recording(cpu) {
        const ran = [];
        const note = (kind, address, bytes) => {
            const { a, x, y, s } = cpu;
            ran.push({ kind, cycle: cycleCount(cpu), address, bytes, a, x, y, s, p: cpu.p.asByte() });
        };
        const instruction = cpu.debugInstruction.add((pc) => {
            note(
                "instruction",
                pc,
                [0, 1, 2].map((i) => cpu.peekmem(pc + i)),
            );
        });
        const interrupt = cpu.debugInterrupt.add((taken, returnsTo) => note(taken, returnsTo, null));
        return { ran, stop: () => [instruction, interrupt].forEach((hook) => hook.remove()) };
    }

    /** A history of `stretches` stretches, each `seconds` long, as the machine ran them. */
    async function recorded(stretches, seconds) {
        const machine = await printingForever(model);
        const cpu = machine.processor;
        const history = new ReplayHistory(cpu);
        const { ran, stop } = recording(cpu);
        for (let stretch = 0; stretch < stretches; stretch++) {
            history.taken(cpu.snapshotState(), null);
            await machine.runFor(seconds * machine.model.cyclesPerSecond);
        }
        stop();
        return { machine, cpu, history, ran };
    }

    it("gives the instructions and interrupts the machine ran, the newest last, painting none of them and leaving the machine and its picture alone", async () => {
        const { machine, cpu, history, ran } = await recorded(ForwardWindows, ForwardWindowSeconds);
        const painted = vi.fn();
        cpu.video.paint_ext = painted;
        const before = machineNow(machine);
        const { entries, stoppedBy } = finished(recentInstructions(history, TraceEntries));
        expect(ran.length).toBeGreaterThan(TraceEntries);
        expect(new Set(entries.map(({ kind }) => kind))).toEqual(new Set(["instruction", "irq"]));
        expect([entries, stoppedBy]).toEqual([ran.slice(-TraceEntries), null]);
        expect(entries[0].cycle).toBeLessThan(snapshotCycle(cpu, history.snapshots().at(-1)));
        expect(machineNow(machine)).toEqual(before);
        expect(painted).not.toHaveBeenCalled();
    });

    it.each([
        ["the history ends", () => {}, null],
        ["something no replay crosses", (cpu) => cpu.inputLog.refuse("a disc change"), "a disc change"],
        ["an older stretch did not repeat", (cpu) => cpu.writemem(UnloggedAddress, 0x42), Unrepeated],
    ])("gives fewer where %s", async (_, change, stoppedBy) => {
        const machine = await printingForever(model);
        const cpu = machine.processor;
        const history = new ReplayHistory(cpu);
        history.taken(cpu.snapshotState(), null);
        const { ran, stop } = recording(cpu);
        await seconds(machine, ForwardWindowSeconds);
        change(cpu);
        await seconds(machine, ForwardWindowSeconds);
        history.taken(cpu.snapshotState(), null);
        const newest = ran.length;
        await seconds(machine, ForwardWindowSeconds);
        stop();
        const entries = stoppedBy ? ran.slice(newest) : ran;
        expect(finished(recentInstructions(history, ran.length + 1))).toEqual({ entries, stoppedBy });
    });

    it("refuses where the run did not repeat", async () => {
        const { machine, history } = await recorded(1, ForwardWindowSeconds);
        machine.writebyte(ScratchAddress, 0x42);
        await seconds(machine, ForwardWindowSeconds);
        expect(finished(recentInstructions(history, TraceEntries))).toEqual({
            refusal: "The trace could not repeat the machine's run exactly.",
        });
    });

    it("replays forward only the stretches between the cycles asked for", async () => {
        const { cpu, history, ran } = await recorded(ForwardWindows, ForwardWindowSeconds);
        const [, middle, newest] = history.snapshots().map((snapshot) => snapshotCycle(cpu, snapshot));
        const cycles = [];
        const hooks = {
            instruction: () => void cycles.push(cycleCount(cpu)),
            read: null,
            write: null,
            interrupt: null,
        };
        const replayed = finished(history.replayForward(middle + 1, newest, { hooks }));
        expect(replayed).toEqual({ from: middle, to: newest, stoppedBy: null });
        const inStretch = ran.filter(({ kind, cycle }) => kind === "instruction" && cycle >= middle && cycle < newest);
        expect(cycles).toEqual(inStretch.map(({ cycle }) => cycle));
    });
});

describe("Replaying a Master's writes to its CMOS", () => {
    it.each([
        ["stepping back", ({ history }) => expect(history.stepBack(false)).toBeNull()],
        [
            "previewing a rewind",
            ({ history, start }) => {
                const original = history.original();
                previewFrame(history, start);
                history.putBack(original);
            },
        ],
    ])("leaves the settings, the clock and the stored copy as the machine had them after %s", async (_, replay) => {
        const stored = [];
        const machine = await booted("Master", {
            cmosPersistence: { load: () => null, save: (store) => stored.push([...store]) },
        });
        const cpu = machine.processor;
        for (const line of [...WriteCmosRepeatedly, "RUN"]) await machine.type(line);
        const history = historyFromHere(machine);
        const start = cpu.snapshotState();
        await machine.runUntilInput();
        singleStep(cpu);
        const { store: settings, timeOffset, heldDate, heldTime } = cpu.sysvia.cmos.snapshotState();
        const clock = () => {
            const { timeOffset, heldDate, heldTime } = cpu.sysvia.cmos;
            return { timeOffset, heldDate, heldTime };
        };
        expect(settings[LastCmosAddress]).toBe(CmosWrites & 0xff);
        expect(timeOffset).not.toBe(0);
        expect(stored.at(-1)).toEqual(settings);

        replay({ cpu, history, start });

        expect([cpu.sysvia.cmos.store, stored.at(-1), clock()]).toEqual([
            settings,
            settings,
            { timeOffset, heldDate, heldTime },
        ]);
    });
});

it("replays a Compact's joystick exactly, which MOS 5.10 reads each centisecond", async () => {
    const machine = await booted("MasterCompact");
    const joystick = machine.processor.digitalJoystick;
    const history = historyFromHere(machine);
    await seconds(machine, AroundAnInputSeconds);
    joystick.setLines(JoystickLines.left | JoystickLines.fire);
    await seconds(machine, AroundAnInputSeconds);
    joystick.setLines(0);
    await seconds(machine, AroundAnInputSeconds);
    await expectBackAndForthLandsWhereItWas(machine, history);
});

describe("Replaying an Atom's writes to its MMC card", () => {
    const cardOf = (cpu) => cpu.atommc.GetMMCData().map(({ path, data }) => ({ path, data: [...data] }));

    it.each([
        ["stepping back", "after", ({ history }) => expect(history.stepBack(false)).toBeNull()],
        [
            "previewing a rewind",
            "after",
            ({ history, start }) => {
                const original = history.original();
                previewFrame(history, start);
                history.putBack(original);
            },
        ],
        ["rewinding to before it", "before", ({ cpu, start }) => cpu.restoreState(start)],
        [
            "restoring a state saved before it",
            "before",
            ({ cpu, machine, saved }) => restoreSnapshot(cpu, machine.model, snapshotFromJSON(saved)),
        ],
        [
            "restoring a state saved before snapshots held the card",
            "after",
            ({ cpu, start }) => {
                const { card: _, ...files } = start.atommc.files;
                cpu.restoreState({ ...start, atommc: { ...start.atommc, files } });
            },
        ],
    ])("after %s, leaves the card as the machine had it %s the write", async (_, expected, replay) => {
        const machine = await booted("Atom");
        const cpu = machine.processor;
        cpu.atommc.SetMMCData([new WFNFile("/OLD", Uint8Array.of(1, 2, 3))]);
        for (const line of [...AtomPauseThenSaveToTheCard, "RUN"]) await machine.type(line);
        const history = historyFromHere(machine);
        const start = cpu.snapshotState();
        const saved = snapshotToJSON(createSnapshot(cpu, machine.model));
        const before = cardOf(cpu);
        await machine.runUntilInput();
        singleStep(cpu);
        const after = cardOf(cpu);
        expect([before, after].map((card) => card.map(({ path }) => path))).toEqual([["/OLD"], ["/OLD", "/NEW"]]);

        replay({ cpu, machine, history, start, saved });

        expect(cardOf(cpu)).toEqual({ before, after }[expected]);
    });
});

describe("Replaying sends the host none of the machine's sound", () => {
    it.each([
        [
            "the sound chip's changes",
            "B-DFS1.2",
            (cpu, onEvent) => onEvent,
            (cpu) => cpu.soundChip.poke(ChannelZeroLoudest),
        ],
        [
            "the Atom speaker's clicks",
            "Atom",
            (cpu, onEvent) => onEvent,
            (cpu) => cpu.soundChip.speakerGenerator.pushBit(1, 0, 0),
        ],
        [
            "a drive's seek",
            "B-DFS1.2",
            (cpu) => vi.spyOn(cpu.ddNoise, "seekStart"),
            (cpu) => cpu.fdc.drives[0].notifySeekAmount(SeekTracks, SeekStepMs),
        ],
        [
            "the cassette relay's click",
            "B-DFS1.2",
            (cpu) => vi.spyOn(cpu.relayNoise, "motorOn"),
            (cpu) => cpu.acia.setMotor(true),
        ],
    ])("leaves out %s, which a run sends", async (_, model, heard, make) => {
        const onEvent = vi.fn();
        const soundChip = model === "Atom" ? new AtomSoundChip(null, { onEvent }) : new SoundChip(null, { onEvent });
        const machine = await booted(model, { soundChip });
        const cpu = machine.processor;
        const before = cpu.snapshotState();
        const sent = heard(cpu, onEvent);
        sent.mockClear();
        cpu.asReplay(NoReplayHooks, () => make(cpu));
        expect(sent).not.toHaveBeenCalled();
        cpu.restoreState(before);
        sent.mockClear();
        make(cpu);
        expect(sent).toHaveBeenCalled();
    });

    it.each([
        ["stepping back, which lands", (history) => expect(history.stepBack(false)).toBeNull()],
        [
            "searching back, which puts the machine back",
            (history) => finished(history.lastWrite(ScratchAddress, PagedView)),
        ],
        [
            "replaying forward, which puts the machine back",
            (history) =>
                expect(finished(history.replayForward(0, cycleCount(history.cpu), { hooks: NoReplayHooks }))).toEqual(
                    expect.objectContaining({ stoppedBy: null }),
                ),
        ],
    ])("after %s, sends the sound chip as it stands before the machine sounds on", async (_, replay) => {
        const onEvent = vi.fn();
        const machine = await booted("B-DFS1.2", { soundChip: new SoundChip(null, { onEvent }) });
        for (const line of RisingTone) await machine.type(line);
        const history = historyFromHere(machine);
        await seconds(machine, CursorBlinkSeconds);
        const cpu = machine.processor;
        onEvent.mockClear();

        replay(history);
        const { registers, volume } = cpu.soundChip.snapshotState();
        const replayed = onEvent.mock.calls.length;
        await seconds(machine, ForwardWindowSeconds);

        const events = onEvent.mock.calls.map(([event]) => event);
        expect(events.slice(0, replayed).filter(({ kind }) => kind !== "state")).toEqual([]);
        const soundsOn = events.findIndex(({ kind }, i) => i >= replayed && kind !== "state");
        const resync = events.findLastIndex(({ kind }, i) => i < soundsOn && kind === "state");
        expect(soundsOn - resync).toBe(1);
        expect(events[resync].value).toMatchObject({ registers, volume });
    });
});
