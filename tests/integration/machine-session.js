import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { gunzipSync } from "node:zlib";
import { MachineSession, MaxLoggedHits } from "../../src/machine-session.js";
import { BBC, KeyLayout, keyCodes } from "../../src/keymap.js";
import { ATOM } from "../../src/keymap-atom.js";
import { blankImage, guessDiscTypeFromName } from "../../src/fdc.js";
import { PageHistory } from "../../src/replay.js";
import { RepoRoot, litArea } from "./helpers.js";
import { snapshotFromJSON, snapshotToJSON } from "../../src/snapshot.js";
import { DiscLayout } from "../../src/disc.js";
import { BootTimeout, CyclesPerSecond, bootedSession } from "../helpers/machine-session.js";
import { FbHeight, FbWidth } from "../helpers/frame-capturing-video.js";

const CyclesPerInterlacedFrame = 40000;
const CyclesPerNonInterlacedFrame = 39936;

// A run stops at the instruction boundary after the paint, so cyclesRun lands
// either side of the frame length by up to one instruction: seven cycles, plus
// the stretching an RMW on the 1MHz bus picks up. Still far inside the 64
// cycles between an interlaced frame and a non-interlaced one.
const MaxOvershootCycles = 16;

function expectCyclesNear(actual, expected) {
    expect(Math.abs(actual - expected)).toBeLessThanOrEqual(MaxOvershootCycles);
}

async function frameAlignedSession() {
    const session = await bootedSession();
    await session.runFrames();
    return session;
}

const Irq1v = 0x204;
const ResetVector = 0xfffc;

function vectorAt(session, address) {
    const [lo, hi] = session.readMemory(address, 2);
    return lo | (hi << 8);
}

async function cyclesOverFrames(session, frames) {
    const before = session.elapsedCycles;
    for (let i = 0; i < frames; i++) await session.runFrames();
    return session.elapsedCycles - before;
}

describe("MachineSession frame stepping", () => {
    let session;

    beforeAll(async () => {
        session = await frameAlignedSession();
    }, BootTimeout);

    afterAll(() => session.destroy());

    it("advances a single frame", async () => {
        const before = session.frameCount;

        expect(await session.runFrames()).toMatchObject({ framesRun: 1, completed: true });
        expect(session.frameCount).toBe(before + 1);
    });

    it("advances several frames at once", async () => {
        const before = session.frameCount;

        const result = await session.runFrames(3);

        expect(result).toMatchObject({ framesRun: 3, completed: true });
        expectCyclesNear(result.cyclesRun, 3 * CyclesPerInterlacedFrame);
        expect(session.frameCount).toBe(before + 3);
    });

    it("steps whole frames without drifting", async () => {
        expectCyclesNear(await cyclesOverFrames(session, 5), 5 * CyclesPerInterlacedFrame);
    });

    it("leaves no unspent cycles behind for the next run", async () => {
        await session.runFrames();

        const before = session.elapsedCycles;
        await session.runFor(1000);

        expectCyclesNear(session.elapsedCycles - before, 1000);
    });

    it("returns rather than spinning when asked for no frames at all", async () => {
        expect(await session.runFrames(0)).toMatchObject({ framesRun: 0, cyclesRun: 0 });
        expect(await session.runFrames(-1)).toMatchObject({ framesRun: 0, cyclesRun: 0 });
    });

    it("gives up when the machine cannot paint in the cycles allowed", async () => {
        const before = session.frameCount;

        expect(await session.runFrames(1, { maxCycles: 100 })).toMatchObject({ framesRun: 0, completed: false });
        expect(session.frameCount).toBe(before);
    });

    it("stops short when a breakpoint fires", async () => {
        const id = session.addBreakpoint("execute", vectorAt(session, Irq1v));

        const result = await session.runFrames(5);
        const hit = session.hitBreakpoint();
        session.removeBreakpoint(id);

        expect(result.completed).toBe(false);
        expect(result.framesRun).toBeLessThan(5);
        expect(hit).toMatchObject({ id, type: "execute" });
    });
});

describe("MachineSession frame hook", () => {
    const contains = (outer, inner) =>
        outer.x <= inner.x &&
        outer.y <= inner.y &&
        inner.x + inner.width <= outer.x + outer.width &&
        inner.y + inner.height <= outer.y + outer.height;
    let session;

    beforeAll(async () => {
        session = await bootedSession();
        await session.type("MODE 1");
        await session.runUntilPrompt();
    }, BootTimeout);

    afterAll(() => session.destroy());

    it("tells of each whole frame painted, its lit pixels inside the painted extent and the displayed area", async () => {
        const frames = [];
        const hook = session.video.onFrame(({ pixels, ...frame }) =>
            frames.push({
                ...frame,
                lit: litArea(new Uint32Array(pixels.buffer, pixels.byteOffset, FbWidth * FbHeight)),
            }),
        );
        await session.runFrames(2);
        hook.remove();
        await session.runFrames();

        const [{ fieldCount }] = frames;
        expect(frames.map(({ fieldCount, width, height }) => [fieldCount, width, height])).toEqual([
            [fieldCount, FbWidth, FbHeight],
            [fieldCount + 1, FbWidth, FbHeight],
        ]);
        for (const { minx, miny, maxx, maxy, displayed, lit } of frames) {
            expect(displayed).toEqual({ x: 200, y: 64, width: 640, height: 512, teletext: false });
            expect(contains({ x: minx, y: miny, width: maxx - minx, height: maxy - miny }, lit)).toBe(true);
            expect(contains(displayed, lit)).toBe(true);
        }
    });

    it("is told of the frames a step back replays", async () => {
        await session.runFrames();
        session.keepHistory({ recent: 0, seconds: 2 });
        let told = 0;
        const hook = session.video.onFrame(() => told++);
        await session.runFrames(3);
        const run = told;
        expect(session.stepBack(false)).toBeNull();
        hook.remove();
        session.keepHistory({ recent: 0, seconds: 0 });
        // The step back lands before the instruction during which the last frame was painted.
        expect([run, told - run]).toEqual([3, 2]);
    });

    it("lands a step back whose replay a hook throws in, with no breakpoint hit left, then throws", async () => {
        session.keepHistory({ recent: 0, seconds: 2 });
        await session.runFrames();
        const landing = session.elapsedCycles;
        const id = session.addBreakpoint("execute", vectorAt(session, Irq1v));
        await session.runFrames(2);
        expect(session.hitBreakpoint()).toMatchObject({ id });
        const hook = session.video.onFrame(() => {
            throw new Error("from the hook");
        });

        expect(() => session.stepBackTo(landing)).toThrow("from the hook");
        const landed = [session.elapsedCycles, session.hitBreakpoint()];
        hook.remove();
        session.removeBreakpoint(id);
        session.keepHistory({ recent: 0, seconds: 0 });
        expect(landed).toEqual([landing, null]);
    });

    it(
        "rejects the run when a hook throws, and runs on as a machine whose hook did not",
        async () => {
            const [thrown, plain] = await Promise.all([bootedSession(), bootedSession()]);
            const hook = thrown.video.onFrame(() => {
                throw new Error("from the hook");
            });
            await expect(thrown.runFrames(3)).rejects.toThrow("from the hook");
            hook.remove();
            await plain.runFrames();
            await Promise.all([thrown.runFrames(5), plain.runFrames(5)]);
            const state = (machine) => ({
                registers: machine.registers(),
                cycles: machine.elapsedCycles,
                frames: machine.frameCount,
                memory: machine.memory.peekRange(0, 0x8000),
            });
            expect(state(thrown)).toEqual(state(plain));
            const throwsNull = thrown.video.onFrame(() => {
                throw null;
            });
            await expect(thrown.runFrames(3)).rejects.toBeNull();
            throwsNull.remove();
            thrown.destroy();
            plain.destroy();
        },
        BootTimeout,
    );
});

describe("MachineSession running for cycles", () => {
    let session;

    beforeAll(async () => {
        session = await frameAlignedSession();
    }, BootTimeout);

    afterAll(() => session.destroy());

    const breakOnNextInterrupt = () => session.addBreakpoint("execute", vectorAt(session, Irq1v));

    it("reports the cycles it ran", async () => {
        const before = session.elapsedCycles;

        const result = await session.runFor(1000);

        expect(result.completed).toBe(true);
        expect(result.cyclesRun).toBe(session.elapsedCycles - before);
        expectCyclesNear(result.cyclesRun, 1000);
    });

    it("stops short when a breakpoint fires and reports only the cycles run", async () => {
        const id = breakOnNextInterrupt();
        const before = session.elapsedCycles;

        const result = await session.runFor(600000);
        session.removeBreakpoint(id);

        expect(result.completed).toBe(false);
        expect(result.cyclesRun).toBe(session.elapsedCycles - before);
        expect(result.cyclesRun).toBeLessThan(CyclesPerInterlacedFrame);
    });

    it("reports the status register as a byte", () => {
        const { p } = session.snapshot({ includeRoms: false }).machine;
        expect(session.registers()).toMatchObject({ p, pHex: `0x${p.toString(16).toUpperCase().padStart(2, "0")}` });
    });

    it("leaves no unspent cycles behind after a breakpoint stop", async () => {
        const id = breakOnNextInterrupt();
        await session.runFor(600000);
        session.removeBreakpoint(id);

        expectCyclesNear((await session.runFor(1000)).cyclesRun, 1000);
    });
});

describe("MachineSession watching execution", () => {
    const ProgramAddress = 0x2000;
    const Program = [0xa9, 0x01, 0xa2, 0x02, 0xa0, 0x03, 0x60]; // LDA #1, LDX #2, LDY #3, RTS
    const ProgramPcs = [0x2000, 0x2002, 0x2004, 0x2006];
    let session;

    beforeAll(async () => {
        session = await frameAlignedSession();
    }, BootTimeout);

    afterAll(() => session.destroy());

    afterEach(() => {
        session.clearBreakpoints();
        session.resetBreakpointHits();
    });

    const irqHandler = () => vectorAt(session, Irq1v);

    async function stopAtProgramStart(program = Program, { keepBreakpoint = false } = {}) {
        session.writeMemory(ProgramAddress, program);
        const id = session.addBreakpoint("execute", ProgramAddress);
        await session.type(`CALL &${ProgramAddress.toString(16)}`);
        if (!session.hitBreakpoint()) await session.runFor(CyclesPerInterlacedFrame);
        expect(session.hitBreakpoint().id).toBe(id);
        if (!keepBreakpoint) session.removeBreakpoint(id);
        session.resetBreakpointHits();
    }

    it("logs, lists and changes breakpoints with a range, a condition and a hit count", async () => {
        await stopAtProgramStart();
        const logged = session.addBreakpoint("execute", ProgramPcs[1], { end: ProgramPcs[3], action: "log" });
        const stopping = session.addBreakpoint("execute", ProgramPcs[0], { condition: "A = 1", hitCount: 2 });
        session.updateBreakpoint(stopping, { enabled: false, type: "read", address: 0, kind: "read", start: 0 });

        await session.runFor(CyclesPerInterlacedFrame);

        expect(session.hitBreakpoint()).toBeNull();
        expect(session.drainBreakpointLog().hits.map(({ id, address }) => [id, address])).toEqual(
            ProgramPcs.slice(1).map((address) => [logged, address]),
        );
        expect(session.drainBreakpointLog()).toEqual({ hits: [], dropped: 0 });
        expect(session.listBreakpoints()).toEqual([
            expect.objectContaining({ id: logged, type: "execute", address: ProgramPcs[1], end: ProgramPcs[3] }),
            expect.objectContaining({
                id: stopping,
                type: "execute",
                address: ProgramPcs[0],
                condition: "A = 1",
                hitCount: 2,
                enabled: false,
                hits: 0,
            }),
        ]);
    });

    it("reports the byte a read-modify-write stores, after the 6502's dummy write of the old one", async () => {
        const Counter = 0x1900;
        const IncrementCounter = [0xee, Counter & 0xff, Counter >> 8, 0x60]; // INC &1900, RTS
        session.writeMemory(Counter, [0x41]);
        await stopAtProgramStart(IncrementCounter);
        const id = session.addBreakpoint("write", Counter);

        await session.runFor(CyclesPerInterlacedFrame);

        expect(session.hitBreakpoint()).toEqual({ id, type: "write", address: Counter, value: 0x42 });
    });

    it("stops only as the machine takes an IRQ with the vsync flag set, at the handler the vector names", async () => {
        const IrqVector = 0xfffe;
        const SysViaIfr = 0xfe4d;
        const VsyncFlag = 0x02;
        // The System VIA's timer 1 interrupts twice as often as vsync, so most IRQs are not vsync's.
        const Stops = 4;
        const id = session.addBreakpoint("irq", undefined, { condition: "?&FE4D AND 2" });

        for (let stop = 0; stop < Stops; stop++) {
            await session.runFor(2 * CyclesPerInterlacedFrame);
            expect(session.hitBreakpoint()).toEqual({ id, type: "irq", address: vectorAt(session, IrqVector) });
            expect(session.readMemory(SysViaIfr, 1)[0] & VsyncFlag).toBe(VsyncFlag);
            session.resetBreakpointHits();
        }
        expect(session.listBreakpoints()).toEqual([expect.objectContaining({ id, type: "irq", address: undefined })]);
    });

    it("stops at the start of a TV line, changing and listing it by its line", async () => {
        const Line = 100;
        const LaterLine = 120;
        const id = session.addBreakpoint("line", undefined, { line: Line });
        session.updateBreakpoint(id, { line: LaterLine });

        await session.runFor(2 * CyclesPerInterlacedFrame);

        expect(session.hitBreakpoint()).toMatchObject({ id, type: "line" });
        expect(session.listBreakpoints()).toEqual([expect.objectContaining({ id, type: "line", line: LaterLine })]);
    });

    it("keeps the first hits a log breakpoint logs between drains, counting the rest", async () => {
        const id = session.addBreakpoint("execute", 0x0000, { end: 0xffff, action: "log" });
        await session.runFor(3 * CyclesPerInterlacedFrame);
        session.removeBreakpoint(id);

        const { hits, dropped } = session.drainBreakpointLog();

        expect(hits).toHaveLength(MaxLoggedHits);
        expect(dropped).toBeGreaterThan(0);
    });

    it("keeps a breakpoint's hit count across resetBreakpointHits, so it stops again at the next hit", async () => {
        const handler = irqHandler();
        const id = session.addBreakpoint("execute", handler, { hitCount: 2 });
        const runToHit = async () => {
            while (!session.hitBreakpoint()) await session.runFor(CyclesPerInterlacedFrame);
            session.resetBreakpointHits();
        };

        await runToHit();
        await runToHit();

        expect(session.listBreakpoints()[0]).toMatchObject({ id, hits: 3 });
    });

    it("keeps running whatever the watcher returns", async () => {
        const remove = session.onExecute(() => true);

        const result = await session.runFor(CyclesPerInterlacedFrame);
        remove();

        expect(result.completed).toBe(true);
    });

    it("stops reporting once removed", async () => {
        const seen = new Set();
        session.onExecute((pc) => seen.add(pc))();

        await session.runFor(CyclesPerInterlacedFrame);

        expect(seen.size).toBe(0);
    });

    it("reports the address runUntilAddress stopped at to a watcher added after", async () => {
        const handler = irqHandler();
        await session.runUntilAddress(handler);
        const pcs = [];
        const remove = session.onExecute((pc) => pcs.push(pc));

        await session.runFor(10);
        remove();

        expect(pcs[0]).toBe(handler);
    });

    it("reports each instruction once across a breakpoint stop and resume", async () => {
        await stopAtProgramStart();
        const pcs = [];
        const remove = session.onExecute((pc) => {
            if (pc >= ProgramAddress && pc < ProgramAddress + Program.length) pcs.push(pc);
        });
        session.addBreakpoint("execute", ProgramPcs[2]);

        const stopped = await session.runFor(CyclesPerInterlacedFrame);
        session.clearBreakpoints();
        await session.runFor(CyclesPerInterlacedFrame);
        remove();

        expect(stopped.completed).toBe(false);
        expect(pcs).toEqual(ProgramPcs);
    });

    it("removes a watcher that removes itself at the address it was added stopped at", async () => {
        const handler = irqHandler();
        await session.runUntilAddress(handler);
        const pcs = [];
        const remove = session.onExecute((pc) => {
            pcs.push(pc);
            if (pc === handler) remove();
        });

        await session.runFor(CyclesPerInterlacedFrame);

        expect(pcs).toEqual([handler]);
    });

    it("reports the restored pc once, and not the one the machine was stopped at before", async () => {
        await stopAtProgramStart();
        const state = session.snapshot();
        session.addBreakpoint("execute", ProgramPcs[2]);
        await session.runFor(CyclesPerInterlacedFrame);
        session.clearBreakpoints();
        const pcs = [];
        const remove = session.onExecute((pc) => {
            if (pc >= ProgramAddress && pc < ProgramAddress + Program.length) pcs.push(pc);
        });

        session.restore(state);
        await session.runFor(CyclesPerInterlacedFrame);
        remove();

        expect(pcs).toEqual(ProgramPcs);
    });

    it("runs on past a breakpoint it was saved at, showing the restored pc to a watcher added since", async () => {
        await stopAtProgramStart(Program, { keepBreakpoint: true });
        const state = session.snapshot();
        await session.runFor(CyclesPerInterlacedFrame);
        const pcs = [];
        const remove = session.onExecute((pc) => pcs.push(pc));

        session.restore(state);
        const result = await session.runFor(CyclesPerInterlacedFrame);
        remove();

        expect(result.completed).toBe(true);
        expect(session.hitBreakpoint()).toBeNull();
        expect(pcs[0]).toBe(ProgramAddress);
    });

    it("stops at a breakpoint at the restored pc of a state saved running", async () => {
        await session.runFor(CyclesPerInterlacedFrame);
        const state = session.snapshot();
        const id = session.addBreakpoint("execute", session.registers().pc);
        expect(await session.runFor(CyclesPerInterlacedFrame)).toEqual({ cyclesRun: 0, completed: false });
        session.resetBreakpointHits();

        session.restore(state);
        const result = await session.runFor(CyclesPerInterlacedFrame);

        expect(result).toEqual({ cyclesRun: 0, completed: false });
        expect(session.hitBreakpoint().id).toBe(id);
    });

    it("propagates an exception from a watcher out of the run and still removes it", async () => {
        const remove = session.onExecute(() => {
            throw new Error("watcher failed");
        });

        await expect(session.runFor(CyclesPerInterlacedFrame)).rejects.toThrow("watcher failed");
        remove();

        expect((await session.runFor(CyclesPerInterlacedFrame)).completed).toBe(true);
    });

    it("lets a breakpoint fire at the address where a watcher removes itself", async () => {
        const handler = irqHandler();
        const id = session.addBreakpoint("execute", handler);
        let removedAt;
        const remove = session.onExecute((pc) => {
            if (pc !== handler) return;
            removedAt = session.elapsedCycles;
            remove();
        });

        const result = await session.runFor(CyclesPerInterlacedFrame);

        expect(result.completed).toBe(false);
        expect(session.hitBreakpoint().id).toBe(id);
        expect(session.elapsedCycles).toBe(removedAt);
    });

    it("lets a breakpoint added after a watcher fire where the watcher removes itself", async () => {
        await stopAtProgramStart();
        const remove = session.onExecute((pc) => {
            if (pc === ProgramPcs[2]) remove();
        });
        const id = session.addBreakpoint("execute", ProgramPcs[2]);

        const result = await session.runFor(CyclesPerInterlacedFrame);

        expect(result.completed).toBe(false);
        expect(session.hitBreakpoint().id).toBe(id);
        session.clearBreakpoints();
        await session.runFor(CyclesPerInterlacedFrame);
    });

    it("can call a remover twice", async () => {
        const remove = session.onExecute(() => {});
        remove();

        expect(() => remove()).not.toThrow();
    });

    it("offers the resumed instruction to a watcher added at the stop, after another removed itself", async () => {
        await stopAtProgramStart();
        const pcs = [];
        let removeAdded;
        const removeFirst = session.onExecute((pc) => {
            if (pc === ProgramPcs[2]) removeFirst();
        });
        const removeAdder = session.onExecute((pc) => {
            if (pc !== ProgramPcs[2]) return;
            removeAdder();
            removeAdded = session.onExecute((seen) => pcs.push(seen));
        });
        session.addBreakpoint("execute", ProgramPcs[2]);

        expect((await session.runFor(CyclesPerInterlacedFrame)).completed).toBe(false);
        session.clearBreakpoints();
        await session.runFor(10);
        removeAdded();

        expect(pcs[0]).toBe(ProgramPcs[2]);
    });

    it.each([
        ["a frame painted", () => session.runFrames(1)],
        [
            "a write breakpoint",
            async () => {
                session.addBreakpoint("write", 0x70);
                session.writeMemory(ProgramAddress, [0x85, 0x70, 0x60]); // STA &70, RTS
                await session.type(`CALL &${ProgramAddress.toString(16)}`);
                if (!session.hitBreakpoint()) await session.runFor(CyclesPerInterlacedFrame);
                expect(session.hitBreakpoint().type).toBe("write");
            },
        ],
    ])("stops at once for a breakpoint added where %s stopped it", async (_name, stop) => {
        await stop();
        session.clearBreakpoints();
        session.resetBreakpointHits();
        const id = session.addBreakpoint("execute", session.registers().pc);

        const result = await session.runFor(CyclesPerInterlacedFrame);

        expect(result).toEqual({ completed: false, cyclesRun: 0 });
        expect(session.hitBreakpoint().id).toBe(id);
    });

    it("does not stop again at the breakpoint it resumes from", async () => {
        await stopAtProgramStart(Program, { keepBreakpoint: true });

        const result = await session.runFor(CyclesPerInterlacedFrame);

        expect(result.completed).toBe(true);
        expect(session.hitBreakpoint()).toBe(null);
    });

    it("stops once for two breakpoints at one address, and records both", async () => {
        await stopAtProgramStart();
        const first = session.addBreakpoint("execute", ProgramPcs[2]);
        const second = session.addBreakpoint("execute", ProgramPcs[2]);

        const stopped = await session.runFor(CyclesPerInterlacedFrame);
        session.removeBreakpoint(first);
        const alsoHit = session.hitBreakpoint();
        session.resetBreakpointHits();
        const resumed = await session.runFor(CyclesPerInterlacedFrame);

        expect(stopped.completed).toBe(false);
        expect(alsoHit.id).toBe(second);
        expect(resumed.completed).toBe(true);
        expect(session.hitBreakpoint()).toBe(null);
    });

    it("does not stop or record a hit for a breakpoint added at the address it is stopped at", async () => {
        await stopAtProgramStart();
        session.addBreakpoint("execute", ProgramAddress);

        const resumed = await session.runFor(CyclesPerInterlacedFrame);

        expect(resumed.completed).toBe(true);
        expect(session.hitBreakpoint()).toBe(null);
    });

    it("fires a write breakpoint on the instruction an execute breakpoint stopped at", async () => {
        const StoreAddress = 0x70;
        const storeProgram = [0xa9, 0x2a, 0x85, StoreAddress, 0x60]; // LDA #42, STA &70, RTS
        await stopAtProgramStart(storeProgram);
        const execute = session.addBreakpoint("execute", ProgramAddress + 2);
        const write = session.addBreakpoint("write", StoreAddress);

        await session.runFor(CyclesPerInterlacedFrame);
        const atStore = session.hitBreakpoint();
        session.resetBreakpointHits();
        await session.runFor(CyclesPerInterlacedFrame);
        const afterStore = session.hitBreakpoint();

        expect(atStore.id).toBe(execute);
        expect(afterStore).toEqual({ id: write, type: "write", address: StoreAddress, value: 42 });
    });

    it("reports the value a zero page read breakpoint saw", async () => {
        const LoadAddress = 0x70;
        await stopAtProgramStart([0xa5, LoadAddress, 0x60]); // LDA &70, RTS
        session.writeMemory(LoadAddress, [42]);
        const read = session.addBreakpoint("read", LoadAddress);

        await session.runFor(CyclesPerInterlacedFrame);

        expect(session.hitBreakpoint()).toEqual({ id: read, type: "read", address: LoadAddress, value: 42 });
    });

    it("does not report the address it was added stopped at once reset moves the pc", async () => {
        const handler = irqHandler();
        await session.runUntilAddress(handler);
        const pcs = [];
        const remove = session.onExecute((pc) => pcs.push(pc));

        session.reset();
        await session.runFor(100);
        remove();

        expect(pcs[0]).toBe(vectorAt(session, ResetVector));
        expect(pcs).not.toContain(handler);
    });
});

describe("MachineSession breakpoints across a reset", () => {
    it("stops again at the reset address after a reset while stopped there", async () => {
        const session = new MachineSession("B-DFS1.2");
        await session.initialise();
        const id = session.addBreakpoint("execute", vectorAt(session, ResetVector));
        expect((await session.runFor(CyclesPerInterlacedFrame)).completed).toBe(false);
        session.resetBreakpointHits();

        session.reset();
        const result = await session.runFor(CyclesPerInterlacedFrame);

        expect(result).toEqual({ completed: false, cyclesRun: 0 });
        expect(session.hitBreakpoint().id).toBe(id);
        session.destroy();
    });
});

describe("MachineSession keyboard", () => {
    let session;
    const HoldCycles = 200000; // a tenth of a second, several OS keyboard scans

    beforeAll(async () => {
        session = await frameAlignedSession();
    }, BootTimeout);

    afterAll(() => session.destroy());

    async function pressRaw(key) {
        session.keyDownRaw(key);
        await session.runFor(HoldCycles);
        session.keyUpRaw(key);
        await session.runFor(HoldCycles);
    }

    it("types a key pressed by matrix position", async () => {
        await pressRaw(BBC.A);
        await pressRaw(BBC.RETURN);

        expect((await session.runUntilPrompt()).screenText).toContain("A");
    });

    it("reports the keys held, however they were pressed", () => {
        session.keyDownRaw(BBC.A);
        session.keyDown(keyCodes.SHIFT_LEFT);
        expect(session.heldKeys()).toEqual(expect.arrayContaining([BBC.A, BBC.SHIFT]));

        session.keyUpRaw(BBC.A);
        session.keyUp(keyCodes.SHIFT_LEFT);
        expect(session.heldKeys()).toEqual([]);
    });

    it("refuses a key while typing a breakpoint interrupted still owns the keyboard", async () => {
        const id = session.addBreakpoint("execute", 0xffee); // OSWRCH, echoing the first character
        await session.type("X");
        session.removeBreakpoint(id);

        expect(session.typingPending).toBe(true);
        expect(() => session.keyDown(keyCodes.SHIFT_LEFT)).toThrow(/cancelTyping/);
        expect(() => session.keyDownRaw(BBC.SHIFT)).toThrow(/cancelTyping/);

        session.cancelTyping();
        expect(session.typingPending).toBe(false);
        session.keyDown(keyCodes.SHIFT_LEFT);
        expect(session.heldKeys()).toEqual([BBC.SHIFT]);
        session.keyUp(keyCodes.SHIFT_LEFT);

        await pressRaw(BBC.RETURN);
        await session.runUntilPrompt();
    });

    it("refuses a key it does not know, pressed or released", () => {
        for (const press of [(key) => session.keyDown(key), (key) => session.keyUp(key)]) {
            expect(() => press("Shift_Left")).toThrow(/"Shift_Left" is not a key.*keyCodes in keymap\.js/);
            expect(() => press(null)).toThrow(/null is not a key/);
            expect(() => press({})).toThrow(/\{\} is not a key/);
            expect(() => press(16n)).toThrow(/16n is not a key/);
            const circular = {};
            circular.self = circular;
            expect(() => press(circular)).toThrow(/Circular.* is not a key/);
        }
        expect(session.heldKeys()).toEqual([]);
    });

    it("refuses a pre-2.0 numeric key code, naming what replaced it", () => {
        expect(() => session.keyDown(16)).toThrow(/keyDown: 16 is a numeric key code; since 2\.0.*"ShiftLeft"/);
        expect(() => session.keyUp(16)).toThrow(/keyUp: 16 is a numeric key code/);
        expect(session.heldKeys()).toEqual([]);
    });

    it("accepts a key that no BBC key is mapped to", () => {
        session.keyDown(keyCodes.F12);
        expect(session.heldKeys()).toEqual([]);
        session.keyUp(keyCodes.F12);
    });

    it("releases every key held", () => {
        session.keyDownRaw(BBC.SHIFT);
        session.keyDownRaw(BBC.A);

        session.releaseAllKeys();

        expect(session.heldKeys()).toEqual([]);
    });

    it("releasing every key drops pending typing too", async () => {
        const id = session.addBreakpoint("execute", 0xffee);
        await session.type("X");
        session.removeBreakpoint(id);

        session.releaseAllKeys();

        expect(session.typingPending).toBe(false);
        expect(session.heldKeys()).toEqual([]);
        await pressRaw(BBC.RETURN);
        await session.runUntilPrompt();
    });

    it("presses RETURN once for text that already ends in one", async () => {
        const outputOf = async (text) => {
            await session.type(text);
            return (await session.runUntilPrompt()).elements.map((element) => element.text);
        };
        const expected = await outputOf("PRINT 6*7");

        expect(await outputOf("PRINT 6*7\r")).toEqual(expected);
        expect(await outputOf("PRINT 6*7\n")).toEqual(expected);
        expect(await outputOf("PRINT 6*7\r\n")).toEqual(expected);
    });
});

describe("MachineSession keyboard on the Atom", () => {
    let session;

    beforeAll(async () => {
        session = new MachineSession("Atom");
        await session.initialise();
    });

    afterAll(() => session.destroy());

    it("presses a key it knows", () => {
        session.keyDown(keyCodes.A);
        expect(session.heldKeys()).toEqual([ATOM.A]);
        session.keyUp(keyCodes.A);
        expect(session.heldKeys()).toEqual([]);
    });
});

describe("MachineSession paged memory", () => {
    let session;
    const SidewaysRamBank = 4; // one of the Master's four
    const OtherSidewaysRamBank = 5;

    beforeAll(async () => {
        session = await bootedSession("Master");
    }, BootTimeout);

    afterAll(() => session.destroy());

    it("reports what is paged in, agreeing with the OS's copy of ROMSEL", () => {
        const [romselCopy] = session.readMemory(0xf4, 1);

        expect(session.pagingState()).toEqual({
            romsel: romselCopy,
            bank: romselCopy & 15,
            acccon: expect.any(Number),
        });
    });

    it("reads and writes a sideways bank other than the one paged in", () => {
        const before = session.pagingState();

        session.writeMemory(0x8000, [1, 2, 3], { bank: SidewaysRamBank });
        session.writeMemory(0x8000, [9, 9, 9], { bank: OtherSidewaysRamBank });

        expect(session.readMemory(0x8000, 3, { bank: SidewaysRamBank })).toEqual([1, 2, 3]);
        expect(session.readMemory(0x8000, 3, { bank: OtherSidewaysRamBank })).toEqual([9, 9, 9]);
        expect(session.readMemory(0x8000, 3)).toEqual(session.readMemory(0x8000, 3, { bank: before.bank }));
        expect(session.pagingState()).toEqual(before);
    });

    it("reads and writes shadow RAM apart from main RAM", () => {
        const before = session.pagingState();

        session.writeMemory(0x3000, [10, 20], { shadow: true });
        session.writeMemory(0x3000, [30, 40], { shadow: false });

        expect(session.readMemory(0x3000, 2, { shadow: true })).toEqual([10, 20]);
        expect(session.readMemory(0x3000, 2, { shadow: false })).toEqual([30, 40]);
        expect(session.pagingState()).toEqual(before);
    });

    it("refuses a bank that does not exist", () => {
        expect(() => session.readMemory(0x8000, 1, { bank: 16 })).toThrow(/0 to 15/);
    });
});

describe("MachineSession paged memory on a machine without shadow RAM", () => {
    let session;

    beforeAll(async () => {
        session = await frameAlignedSession();
    }, BootTimeout);

    afterAll(() => session.destroy());

    it("reports ROMSEL and its bank, without ACCCON", () => {
        expect(session.pagingState()).toEqual({ romsel: expect.any(Number), bank: expect.any(Number) });
    });

    it("refuses to page shadow RAM", () => {
        expect(() => session.readMemory(0x3000, 1, { shadow: true })).toThrow(/Master/);
    });

    it("leaves the map alone when it refuses a bank and shadow together", () => {
        const before = session.pagingState();

        expect(() => session.readMemory(0x8000, 1, { bank: 5, shadow: true })).toThrow(/Master/);

        expect(session.pagingState()).toEqual(before);
    });
});

describe("MachineSession frame stepping across a hard reset", () => {
    let session;

    beforeAll(async () => {
        session = await frameAlignedSession();
    }, BootTimeout);

    afterAll(() => session.destroy());

    it("keeps counting frames where the cycle count starts over", async () => {
        const framesBefore = session.frameCount;
        const cyclesBefore = session.elapsedCycles;

        session.reset(true);
        await session.runFrames(2);

        expect(session.frameCount).toBe(framesBefore + 2);
        expect(session.elapsedCycles).toBeLessThan(cyclesBefore);
    });
});

describe("MachineSession frame stepping with interlace off", () => {
    let session;

    beforeAll(async () => {
        session = await frameAlignedSession();
        await session.runUntilPrompt(30);
        await session.type("*TV 0,1\rMODE 1\r");
        await session.runUntilPrompt(30);
        await session.runFrames();
    }, BootTimeout);

    afterAll(() => session.destroy());

    it("follows the shorter frame the CRTC is now producing", async () => {
        expectCyclesNear(await cyclesOverFrames(session, 5), 5 * CyclesPerNonInterlacedFrame);
    });
});

describe("MachineSession snapshots", () => {
    let session;

    beforeAll(async () => {
        session = await frameAlignedSession();
        await session.runUntilPrompt(30);
    }, BootTimeout);

    afterAll(() => session.destroy());

    async function runAndDrain(command) {
        await session.type(`${command}\r`);
        return (await session.runUntilPrompt(30)).screenText;
    }

    it("rewinds memory the machine has written since", async () => {
        await runAndDrain("A%=42");
        const state = session.snapshot();
        await runAndDrain("A%=99");

        expect(await runAndDrain("PRINT A%")).toContain("99");
        session.restore(state);

        expect(await runAndDrain("PRINT A%")).toContain("42");
    });

    it("rewinds the cycle count", async () => {
        const state = session.snapshot();
        const cyclesAtSnapshot = session.elapsedCycles;
        await session.runFrames(5);
        expect(session.elapsedCycles).toBeGreaterThan(cyclesAtSnapshot);

        session.restore(state);

        expect(session.elapsedCycles).toBe(cyclesAtSnapshot);
    });

    it("keeps counting frames, as a hard reset does", async () => {
        const state = session.snapshot();
        await session.runFrames(3);
        const framesBefore = session.frameCount;

        session.restore(state);
        await session.runFrames(2);

        expect(session.frameCount).toBe(framesBefore + 2);
    });

    it("puts back text captured but not yet drained", async () => {
        await session.type("PRINT 6*7\r");
        await session.runUntilPrompt(30, { clear: false });
        const state = session.snapshot();

        expect(session.drainOutput().screenText).toContain("42");
        expect(session.drainOutput().screenText).not.toContain("42");

        session.restore(state);

        expect(session.drainOutput().screenText).toContain("42");
    });

    it("rewinds the text cursor along with the machine", async () => {
        await runAndDrain("CLS");
        const state = session.snapshot();
        const rowOfHere = (out) => out.elements.find((element) => element.text.includes("HERE")).y;

        await session.type('PRINT "HERE"\r');
        const withoutDetour = rowOfHere(await session.runUntilPrompt(30));

        session.restore(state);
        await runAndDrain("FOR I%=1 TO 5:PRINT:NEXT");
        session.restore(state);
        await session.type('PRINT "HERE"\r');

        expect(rowOfHere(await session.runUntilPrompt(30))).toBe(withoutDetour);
    });

    it("goes on painting after a restore", async () => {
        const state = session.snapshot();
        await runAndDrain("MODE 1");

        session.restore(state);
        await session.runFrames(2);

        expect(await session.screenshot()).toBeInstanceOf(Buffer);
    });

    it(
        "restores into a different session of the same model",
        async () => {
            await runAndDrain("A%=1234");
            const state = session.snapshot();

            const other = new MachineSession("B-DFS1.2");
            await other.initialise();
            other.restore(state);
            await other.type("PRINT A%\r");

            expect((await other.runUntilPrompt(30)).screenText).toContain("1234");
            other.destroy();
        },
        BootTimeout,
    );
});

describe("MachineSession save files", () => {
    const WelcomePath = path.join(RepoRoot, "public/discs/Welcome.ssd");
    let session;

    beforeEach(async () => {
        session = await bootedSession();
    }, BootTimeout);

    afterEach(() => session.destroy());

    async function enter(line) {
        await session.type(line);
        return (await session.runUntilPrompt(30)).screenText;
    }

    it.each([
        ["by its reference", () => session.loadDiscImage("Welcome.ssd"), { disc1: "Welcome.ssd" }],
        ["from a path, carrying it", () => session.loadDisc(WelcomePath), { disc1Name: "Welcome.ssd" }],
        [
            "from a file: URL, carrying it",
            () => session.loadDiscImage(pathToFileURL(WelcomePath).href),
            { disc1Name: "Welcome.ssd" },
        ],
        [
            "from a path out of the built-in folder, carrying it",
            () => session.loadDiscImage("../discs/Welcome.ssd"),
            { disc1Name: "Welcome.ssd" },
        ],
    ])("brings back the machine and what it wrote to a disc loaded %s", async (_, load, names) => {
        await load();
        await enter("*SAVE MARK 1900 1910");
        await enter("A%=4321");
        const saved = snapshotFromJSON(snapshotToJSON(session.saveSnapshot()));
        expect(saved.media).toMatchObject({ ...names, disc1Layout: DiscLayout.contiguous });
        expect(saved.media.disc1).toBe(names.disc1);
        expect(Object.keys(saved.state.fdc.drives[0].disc.dirtyTracks)).not.toHaveLength(0);

        await session.loadDiscImage("elite.ssd");
        await enter("A%=1");
        await session.type('PRINT "UNREAD"');
        await session.loadSnapshot(saved);

        expect(session.drainOutput().elements).toEqual([]);
        const again = snapshotFromJSON(snapshotToJSON(session.saveSnapshot()));
        expect(again.media).toEqual(saved.media);
        expect(again.state).toEqual(saved.state);
        expect(await enter("*CAT")).toContain("MARK");
        expect(await enter("PRINT A%")).toContain("4321");
    });

    it("refuses a file from another model, leaving the drives alone", async () => {
        await session.loadDiscImage("Welcome.ssd");
        const saved = session.saveSnapshot();
        const master = new MachineSession("Master");
        await master.initialise();

        try {
            await expect(master.loadSnapshot(saved)).rejects.toThrow("Model mismatch");
            expect(master.saveSnapshot().media).toBeUndefined();
        } finally {
            master.destroy();
        }
    });

    it("carries a file: disc under its file name as written, not as the URL encodes it", async () => {
        const folder = await mkdtemp(path.join(os.tmpdir(), "save-file-"));
        try {
            const spaced = path.join(folder, "My Disc.ssd");
            await copyFile(WelcomePath, spaced);
            await session.loadDiscImage(pathToFileURL(spaced).href);
            expect(session.saveSnapshot().media.disc1Name).toBe("My Disc.ssd");
        } finally {
            await rm(folder, { recursive: true });
        }
    });

    it.each([pathToFileURL(WelcomePath).href, "../discs/Welcome.ssd", "x:../package.json", "C:..\\package.json"])(
        "refuses a file naming %s, which no save file carries, leaving the drive alone",
        async (ref) => {
            await session.loadDiscImage("elite.ssd");
            const saved = session.saveSnapshot();
            saved.media = { ...saved.media, disc1: ref };

            await expect(session.loadSnapshot(saved)).rejects.toThrow("cannot name the disc");
            expect(session.saveSnapshot().media.disc1).toBe("elite.ssd");
        },
    );

    it.each(["local:Welcome.ssd", "gd:abc123/Welcome.ssd", "session:1/Welcome.ssd"])(
        "takes a page-only %s from the matching disc in the drive, and asks for it when the drive has another",
        async (ref) => {
            session.loadDisc(WelcomePath);
            const saved = session.saveSnapshot();
            saved.media = { ...saved.media, disc1: ref, disc1ImageData: undefined };
            await session.type("*SAVE MARK 1900 1910");
            await session.runUntilPrompt(30);

            await session.loadSnapshot(saved);
            await session.loadDiscImage("elite.ssd");
            await expect(session.loadSnapshot(saved)).rejects.toThrow("does not hold a matching disc");
        },
    );
});

describe("MachineSession keyboard and media facets", () => {
    const WelcomeDisc = path.join(RepoRoot, "public/discs/Welcome.ssd");
    const WelcomeTape = path.join(RepoRoot, "public/tapes/Welcome.uef");
    const Program = '10PRINT "FROM BASIC";6*7\n';
    let byMethod;
    let byFacet;
    let folder;
    let programFile;

    beforeAll(async () => {
        [byMethod, byFacet] = await Promise.all([bootedSession(), bootedSession()]);
        folder = await mkdtemp(path.join(os.tmpdir(), "facets-"));
        programFile = path.join(folder, "program.bas");
        await writeFile(programFile, Program);
    }, BootTimeout);

    afterAll(async () => {
        byMethod.destroy();
        byFacet.destroy();
        await rm(folder, { recursive: true });
    });

    const bufferOf = (file) => new Uint8Array(readFileSync(path.join(RepoRoot, file))).buffer;
    const held = (session) => session.heldKeys();
    const screen = async (session) => (await session.runUntilPrompt(30)).screenText;
    const saved = (session) => session.saveSnapshot().media;
    const deck = (session) => {
        const { tape, playPressed } = session._machine.processor.tapeInterface;
        return { tape: tape !== undefined, playPressed };
    };
    async function typeUntilEcho(session, type) {
        const id = session.addBreakpoint("execute", 0xffee);
        await type("X");
        session.removeBreakpoint(id);
        expect(session.typingPending).toBe(true);
    }

    it.each([
        ["keyboard.keyDown", (s) => s.keyboard.keyDown(keyCodes.A, true), (s) => s.keyDown(keyCodes.A, true), held],
        ["keyboard.keyDownRaw", (s) => s.keyboard.keyDownRaw(BBC.SHIFT), (s) => s.keyDownRaw(BBC.SHIFT), held],
        ["keyboard.held", (s) => s.keyboard.held(), (s) => s.heldKeys(), held],
        ["keyboard.keyUp", (s) => s.keyboard.keyUp(keyCodes.A), (s) => s.keyUp(keyCodes.A), held],
        ["keyboard.keyUpRaw", (s) => s.keyboard.keyUpRaw(BBC.SHIFT), (s) => s.keyUpRaw(BBC.SHIFT), held],
        [
            "keyboard.releaseAll",
            (s) => (s.keyDownRaw(BBC.A), s.keyboard.releaseAll()),
            (s) => (s.keyDownRaw(BBC.A), s.releaseAllKeys()),
            held,
        ],
        ["keyboard.type", (s) => s.keyboard.type("PRINT 6*7\n"), (s) => s.type("PRINT 6*7"), screen],
        [
            "media.loadDisc by reference",
            (s) => s.media.loadDisc("elite.ssd", { drive: 1 }),
            (s) => s.loadDiscImage("elite.ssd", 1),
            saved,
        ],
        [
            "media.loadDisc from bytes",
            async (s) => void (await s.media.loadDisc({ name: "Welcome.ssd", bytes: readFileSync(WelcomeDisc) })),
            (s) => s.loadDisc(WelcomeDisc),
            saved,
        ],
        [
            "media.loadTape by reference",
            async (s) => void (await s.media.loadTape("Welcome.uef")),
            (s) => s.loadTape(WelcomeTape),
            deck,
        ],
        [
            "media.loadTape from bytes",
            async (s) => void (await s.media.loadTape({ name: "Welcome.uef", bytes: readFileSync(WelcomeTape) })),
            (s) => s.loadTape(WelcomeTape),
            deck,
        ],
        [
            "media.loadBasic from text, not run",
            async (s) => {
                await s.media.loadBasic({ text: Program });
                await s.type("LIST");
            },
            async (s) => {
                await s.loadBasic(Program);
                await s.type("LIST");
            },
            screen,
        ],
        [
            "media.loadBasic from a string, its reference, not run",
            async (s) => {
                await s.media.loadBasic(pathToFileURL(programFile).href);
                await s.type("LIST");
            },
            async (s) => {
                await s.loadBasic(Program);
                await s.type("LIST");
            },
            screen,
        ],
        [
            "media.loadBasic from { ref }, run",
            (s) => s.media.loadBasic({ ref: pathToFileURL(programFile).href }, { run: true }),
            async (s) => {
                await s.loadBasic(Program);
                await s.type("RUN");
            },
            screen,
        ],
        [
            "keyboard.typing",
            async (s) => (await typeUntilEcho(s, (text) => s.keyboard.type(text)), s.keyboard.typing),
            async (s) => (await typeUntilEcho(s, (text) => s.type(text)), s.typingPending),
            (s) => s.typingPending,
        ],
        [
            "keyboard.layout, which leaves the key being typed down,",
            (s) => void (s.keyboard.layout = KeyLayout.physical),
            (s) => void expect(s.heldKeys()).toHaveLength(1),
            (s) => s.heldKeys(),
        ],
        [
            "keyboard.cancelTyping",
            (s) => (s.keyboard.cancelTyping(), s.keyboard.typing),
            (s) => (s.cancelTyping(), s.typingPending),
            (s) => s.typingPending,
        ],
    ])("%s does as the session's own method does", async (_, viaFacet, viaMethod, observe) => {
        const byFacetReturned = await viaFacet(byFacet);
        const byMethodReturned = await viaMethod(byMethod);
        expect({ returned: byFacetReturned }).toMatchObject({ returned: byMethodReturned });
        expect(await observe(byFacet)).toEqual(await observe(byMethod));
    });

    it("types no RETURN it is not given", async () => {
        const { keyboard } = byFacet;
        await keyboard.type("\n");
        await byFacet.runUntilPrompt();
        await keyboard.type("PRINT 6*7");
        await byFacet.runFor(CyclesPerSecond);
        expect(byFacet.drainOutput().screenText).toMatch(/PRINT 6\*7$/);
        await keyboard.type("\n");
        expect((await byFacet.runUntilPrompt()).screenText).toContain("42");
    });

    it("keeps its own copy of a tape given as an ArrayBuffer", async () => {
        const session = await bootedSession();
        const bytes = gunzipSync(readFileSync(WelcomeTape));
        const { buffer } = new Uint8Array(bytes);
        await session.media.loadTape({ name: "Welcome.uef", bytes: buffer });
        new Uint8Array(buffer).fill(0);
        await session.type("*TAPE");
        await session.type("*CAT");
        await session.runFor(30 * CyclesPerSecond);
        expect(session.drainOutput().screenText).toContain("INTRO");
        session.destroy();
    });

    it("refuses a drive the machine does not have", async () => {
        const noDrive = new RangeError("This machine has no drive 2");
        await expect(byFacet.media.loadDisc("no-such.ssd", { drive: 2 })).rejects.toThrow(noDrive);
        expect(() => byFacet.media.ejectDisc(2)).toThrow(noDrive);
        expect(() => byFacet.media.saveDisc(2)).toThrow(noDrive);
    });

    it("saves a disc with what the machine wrote to it, for another machine to load", async () => {
        const session = new MachineSession("B-DFS1.2");
        await session.initialise();
        await session.boot();
        expect(session.media.saveDisc()).toBeNull();
        await session.media.loadDisc({
            name: "work.ssd",
            bytes: blankImage(guessDiscTypeFromName("work.ssd"), "WORK"),
        });
        await session.loadBasic('10 PRINT "KEPT"');
        await session.type('SAVE "PROG"');
        await session.runUntilPrompt();
        const saved = session.media.saveDisc();
        expect(saved.name).toBe("work.ssd");
        session.media.ejectDisc();

        await session.media.loadDisc(saved, { drive: 1 });
        await session.type("NEW");
        await session.runUntilPrompt();
        await session.type('CHAIN ":1.PROG"');
        expect((await session.runUntilPrompt()).screenText).toContain("KEPT");
        session.destroy();
    });

    it("cancels typing on a reset({ hard }), as a Beeb does", async () => {
        await typeUntilEcho(byFacet, (text) => byFacet.keyboard.type(text));
        byFacet.reset({ hard: false });
        expect(byFacet.keyboard.typing).toBe(false);
        await byFacet.runUntilPrompt();
    });

    it("names what it loaded, ejects it, and maps keys through the layout it is given", async () => {
        const session = byFacet;
        const zip = { name: "test-ssd.zip", bytes: bufferOf("tests/unit/zip/test-ssd.zip") };
        const spacedTape = path.join(folder, "My Tape.uef");
        await copyFile(WelcomeTape, spacedTape);
        expect(await session.media.loadDisc(zip, { drive: 1 })).toEqual({ name: "test.ssd", ref: null, ignored: [] });
        expect(await session.media.loadDisc("elite.ssd")).toEqual({ name: "elite.ssd", ref: "elite.ssd", ignored: [] });
        const tapeRef = pathToFileURL(spacedTape).href;
        expect(await session.media.loadTape(tapeRef)).toEqual({ name: "My Tape.uef", ref: tapeRef, ignored: [] });
        const tape = { name: "Welcome.uef", bytes: bufferOf("public/tapes/Welcome.uef") };
        expect(await session.media.loadTape(tape)).toEqual({ name: "Welcome.uef", ref: null, ignored: [] });
        session.media.ejectDisc();
        session.media.ejectDisc(1);
        expect(saved(session)).toBeUndefined();
        session.media.ejectTape();
        expect(deck(session).tape).toBe(false);

        session.keyboard.layout = KeyLayout.gaming;
        expect(() => (session.keyboard.layout = "dvorak")).toThrow("Unknown key layout: dvorak");
        expect(() => (session.keyboard.layout = KeyLayout.natural)).toThrow("natural layout does not map");
        expect(session.keyboard.layout).toBe(KeyLayout.gaming);
        session.keyboard.keyDown(keyCodes.BACK_QUOTE);
        expect(session.keyboard.held()).toEqual([BBC.ESCAPE]);
        session.keyboard.layout = KeyLayout.physical;
        expect(session.keyboard.held()).toEqual([]);
    });
});

describe("MachineSession disc images", () => {
    let session;

    beforeAll(async () => {
        session = await bootedSession();
    }, BootTimeout);

    afterAll(() => session.destroy());

    afterEach(() => vi.restoreAllMocks());

    it("puts a github: disc in a drive from the raw file in the repo", async () => {
        const elite = readFileSync(path.join(RepoRoot, "public/discs/elite.ssd"));
        const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(elite));
        expect(await session.loadDiscImage("github:someone/games@v1/discs/elite.ssd", 1)).toEqual({
            name: "elite.ssd",
            ignored: [],
        });
        expect(fetch).toHaveBeenCalledWith("https://raw.githubusercontent.com/someone/games/v1/discs/elite.ssd");
        await session.type("*CAT 1");
        expect((await session.runUntilPrompt(30)).screenText).toContain("Elite");
    });

    it("puts a built-in disc in drive 0 by its bare name and catalogues it", async () => {
        expect(await session.loadDiscImage("elite.ssd")).toEqual({ name: "elite.ssd", ignored: [] });
        await session.type("*CAT");
        expect((await session.runUntilPrompt(30)).screenText).toContain("Elite");
    });
});

describe("MachineSession VideoNuLA", () => {
    // Palette mode on, for a VideoNuLA; a stock ULA takes it as a plain control register write.
    const NulaPaletteModeOn = 0x11;
    const Mode7UlaControl = 0x4a;
    const UlaFlashBit = 0x01;

    it.each([
        ["has a stock video ULA unless one is asked for", undefined, 0xff, NulaPaletteModeOn, 0],
        ["fits a VideoNuLA when asked", { hasVideoNula: true }, ~UlaFlashBit, Mode7UlaControl, 1],
    ])(
        "%s",
        async (_, opts, ulaControlMask, ulaControl, paletteMode) => {
            const session = await bootedSession("B-DFS1.2", opts);
            await session.type(`?&FE22=&${NulaPaletteModeOn.toString(16)}`);
            await session.runUntilPrompt();
            const { video } = session.snapshot({ includeRoms: false }).machine;
            session.destroy();

            expect(video.ulactrl & ulaControlMask).toBe(ulaControl);
            expect(video.ula.paletteMode).toBe(paletteMode);
        },
        BootTimeout,
    );
});

describe("MachineSession history", () => {
    const LoopAt = 0x2000;
    const CallAt = 0x2003;
    const AfterCall = 0x2006;
    const JumpAt = 0x2007;
    const SubroutineAt = 0x2010;
    const ReturnAt = 0x2013;
    const Counter = 0x1900;
    const Edited = 0x1a00;
    const EditedValue = 0x55;
    const SysViaOrb = 0xfe40;
    const SysViaOra = 0xfe4f;
    // IC32 bit 0 low, then high: the sound chip's write enable, which takes the byte on the slow data bus.
    const SoundChipEnable = 0x00;
    const SoundChipDisable = 0x08;
    const SilenceChannel0 = 0x9f;
    const WriteEnableCycles = 100;
    // SEI and LDX #0, then for ever JSR to STX &1900 and RTS, and INX; with interrupts off nothing comes between.
    const Program = [0x78, 0xa2, 0x00, 0x20, 0x10, 0x20, 0xe8, 0x4c, 0x03, 0x20];
    const Subroutine = [0x8e, Counter & 0xff, Counter >> 8, 0x60];
    const CallLoop = `CALL &${LoopAt.toString(16)}`;
    let session;

    // Each test leaves the machine in the loop, deaf to the keyboard, so each boots its own.
    beforeEach(async () => {
        session = await frameAlignedSession();
    }, BootTimeout);

    afterEach(() => session.destroy());

    // History starts once CALL is in, so that it holds the looping program and not the typing.
    async function loopingWithHistory(sizes) {
        session.writeMemory(LoopAt, Program);
        session.writeMemory(SubroutineAt, Subroutine);
        const id = session.addBreakpoint("execute", LoopAt);
        await session.type(CallLoop);
        if (!session.hitBreakpoint()) await session.runFor(CyclesPerInterlacedFrame);
        expect(session.hitBreakpoint().id).toBe(id);
        session.removeBreakpoint(id);
        session.resetBreakpointHits();
        while (session.typingPending) await session.runFor(CyclesPerInterlacedFrame);
        session.keepHistory(sizes);
        await session.runFrames(5);
    }

    it("refuses every replay while it keeps no history", () => {
        expect([
            session.stepBack(false),
            session.stepBackTo(0),
            session.stepBackOut(),
            session.reverseContinue(),
            session.whoWrote(Counter).refusal,
            session.trace(1).refusal,
        ]).toEqual(Array(6).fill(expect.stringMatching(/keeps no history/)));
        expect(session.historyState()).toEqual({ recent: 0, seconds: 0, snapshots: 0, oldestCycle: null });
    });

    it("steps back one instruction, back over a call and back out of one, through what it kept as it ran", async () => {
        await loopingWithHistory(PageHistory);
        await session.runUntilAddress(AfterCall, 1);

        expect(session.stepBack(true)).toBeNull();
        expect(session.registers().pc).toBe(CallAt);
        expect(session.stepBack(false)).toBeNull();
        expect(session.registers().pc).toBe(AfterCall + 1);
        await session.runUntilAddress(ReturnAt, 1);
        expect(session.stepBackOut()).toBeNull();
        expect(session.registers().pc).toBe(CallAt);
    });

    it("reverse continues to its own breakpoint's previous hit, leaving no hit to report, and runs on from there", async () => {
        await loopingWithHistory(PageHistory);
        session.addBreakpoint("execute", AfterCall);
        await session.runFor(CyclesPerInterlacedFrame);
        const x = session.registers().x;
        expect(session.hitBreakpoint()).not.toBeNull();

        expect(session.reverseContinue()).toBeNull();
        expect([session.registers().pc, session.registers().x]).toEqual([AfterCall, x - 1]);
        expect(session.hitBreakpoint()).toBeNull();
        await session.runFor(CyclesPerInterlacedFrame);
        expect([session.registers().pc, session.registers().x]).toEqual([AfterCall, x]);
    });

    it("replays its own memory writes, and refuses to go back past one paged in for that write alone", async () => {
        await loopingWithHistory(PageHistory);
        session.writeMemory(Edited, [EditedValue]);
        await session.runFrames(2);

        expect(session.whoWrote(Edited)).toMatchObject({ write: { pc: null, value: EditedValue } });
        session.writeMemory(Edited, [EditedValue], { bank: 0 });
        expect(session.stepBack(false)).toBe(
            "Step back cannot go back past a write to memory paged in for that write alone.",
        );
    });

    it("finds who wrote a byte, and steps back to that write", async () => {
        await loopingWithHistory(PageHistory);
        await session.runUntilAddress(AfterCall, 1);

        const { write } = session.whoWrote(Counter);
        expect(write).toMatchObject({ pc: SubroutineAt, value: session.registers().x });
        expect(session.stepBackTo(write.cycle)).toBeNull();
        expect([session.registers().pc, session.elapsedCycles]).toEqual([SubroutineAt, write.cycle]);
    });

    it("traces the instructions it ran, the newest last, leaving the machine where it was", async () => {
        await loopingWithHistory(PageHistory);
        await session.runUntilAddress(AfterCall, 1);
        const { x } = session.registers();

        const { entries, stoppedBy } = session.trace(4);
        expect([entries.map(({ address }) => address), entries[2].x, stoppedBy]).toEqual([
            [JumpAt, CallAt, SubroutineAt, ReturnAt],
            x,
            null,
        ]);
        expect(session.registers().pc).toBe(AfterCall);
    });

    it("refuses to replay while text from type() is still going in", async () => {
        session.writeMemory(LoopAt, Program);
        session.writeMemory(SubroutineAt, Subroutine);
        session.keepHistory(PageHistory);
        session.addBreakpoint("execute", LoopAt);
        await session.type(CallLoop);
        expect(session.typingPending).toBe(true);

        expect([session.stepBack(false), session.whoWrote(Counter).refusal, session.trace(1).refusal]).toEqual(
            Array(3).fill(expect.stringMatching(/still being typed/)),
        );
    });

    // One-a-second snapshots only, so that the step back replays frames from the one before the reset.
    it("counts no frames, captures no sound writes and keeps the text as it replays", async () => {
        await loopingWithHistory({ recent: 0, seconds: PageHistory.seconds });
        const chip = session._soundChip;
        chip.startCapture();
        session.reset(false);
        await session.runFrames(10);
        expect(chip.stopCapture()).not.toEqual([]);
        const [frames, text] = [session.frameCount, session.drainOutput({ clear: false })];
        chip.startCapture();

        expect(session.whoWrote(Counter).write).not.toBeNull();
        expect(session.stepBack(false)).toBeNull();
        expect([chip.stopCapture(), session.frameCount, session.drainOutput()]).toEqual([[], frames, text]);
    });

    it.each([
        ["whoWrote", () => session.whoWrote(Counter)],
        ["stepBack", () => session.stepBack(false)],
    ])(
        "times the sound writes either side of %s by the cycles the machine ran forward between them",
        async (_name, replay) => {
            await loopingWithHistory({ recent: 0, seconds: PageHistory.seconds });
            const chip = session._soundChip;
            // The chip takes the byte a few cycles after its write enable goes low.
            const soundWrite = async () => {
                session.writeMemory(SysViaOra, [SilenceChannel0]);
                session.writeMemory(SysViaOrb, [SoundChipEnable]);
                const enabledAt = session.elapsedCycles;
                await session.runFor(WriteEnableCycles);
                session.writeMemory(SysViaOrb, [SoundChipDisable]);
                return enabledAt;
            };
            chip.startCapture();
            const first = await soundWrite();
            await session.runFor(CyclesPerInterlacedFrame);
            const before = session.elapsedCycles;
            replay();
            const steppedBack = before - session.elapsedCycles;
            const second = await soundWrite();

            const [a, b] = chip.stopCapture();
            expect(b.cycle - a.cycle).toBe(second - first + steppedBack);
        },
    );

    it.each([
        ["a soft reset, which it replays", () => session.reset(false), null],
        ["a soft reset asked for as a web Beeb's is", () => session.reset({ hard: false }), null],
        ["a reset({}), which is soft too", () => session.reset({}), null],
        ["keeping history afresh", () => session.keepHistory(PageHistory), /nothing to step back to/],
        ["switching history off", () => session.keepHistory({ recent: 0, seconds: 0 }), /keeps no history/],
        ["a read of RAM, which it needs no log of", () => session.readMemory(Counter, 1), null],
        ["a read of a device register", () => session.readMemory(SysViaOrb, 1), /past a read of a device register/],
        ["a tape", () => session.loadTape(path.join(RepoRoot, "public/tapes/Welcome.uef")), /past a tape change/],
        [
            "a disc from a file",
            () => session.loadDisc(path.join(RepoRoot, "public/discs/elite.ssd")),
            /past a disc change in drive 0/,
        ],
        ["a restore", () => session.restore(session.snapshot()), /nothing to step back to/],
        ["loading a save file", () => session.loadSnapshot(session.saveSnapshot()), /nothing to step back to/],
        ["a BASIC program", () => session.loadBasic('PRINT "HI"'), /past a BASIC program going into memory/],
        ["a disc", () => session.loadDiscImage("elite.ssd", 1), /past a disc change in drive 1/],
        ["a hard reset", () => session.reset(true), /nothing to step back to/],
        ["a hard reset asked for as a web Beeb's is", () => session.reset({ hard: true }), /nothing to step back to/],
    ])("steps back across %s as the history allows", async (_name, act, refusal) => {
        await loopingWithHistory(PageHistory);
        await act();

        expect(session.stepBack(false)).toEqual(refusal === null ? null : expect.stringMatching(refusal));
    });

    it("takes snapshots again soon after a step back forgets the newer ones", async () => {
        const Seconds = 3;
        await loopingWithHistory({ recent: 0, seconds: Seconds });
        await session.runFor(Seconds * CyclesPerSecond);

        expect(session.stepBackTo(session.historyState().oldestCycle)).toBeNull();
        expect(session.historyState().snapshots).toBe(1);
        await session.runFor(CyclesPerSecond + CyclesPerInterlacedFrame);
        expect(session.historyState().snapshots).toBe(2);
    });

    it("keeps as many snapshots as it is asked to, the oldest as far back as the one-a-second ones reach", async () => {
        const Recent = 2;
        const Seconds = 3;
        await loopingWithHistory({ recent: Recent, seconds: Seconds });
        await session.runFor((Seconds + 2) * CyclesPerSecond);

        const { snapshots, oldestCycle, ...sizes } = session.historyState();
        expect(sizes).toEqual({ recent: Recent, seconds: Seconds });
        expect(snapshots).toBe(Recent + Seconds);
        expect(session.elapsedCycles - oldestCycle).toBeGreaterThan((Seconds - 1) * CyclesPerSecond);
        expect(session.elapsedCycles - oldestCycle).toBeLessThan((Seconds + 1) * CyclesPerSecond);
    });
});

describe("MachineSession inspectHardware", () => {
    const BbcDevices = ["sysvia", "uservia", "crtc", "ula", "sound", "fdc", "acia", "serial", "adc", "paging"];
    const WallClockMs = Date.UTC(1986, 0, 1);

    // The Master's clock chip follows the host's clock, which must not tick between two reads a test compares.
    beforeEach(() => vi.spyOn(Date, "now").mockReturnValue(WallClockMs));
    afterEach(() => vi.restoreAllMocks());

    it.each([
        ["B-DFS1.2", {}, BbcDevices],
        [
            "Master",
            { tube: true, hasVideoNula: true },
            [
                "sysvia",
                "uservia",
                "crtc",
                "ula",
                "nula",
                "sound",
                "fdc",
                "acia",
                "serial",
                "adc",
                "tube",
                "cmos",
                "paging",
            ],
        ],
        ["MasterCompact", {}, ["sysvia", "uservia", "crtc", "ula", "sound", "fdc", "acia", "serial", "cmos", "paging"]],
        ["Atom-Tape", {}, ["via", "ppia"]],
        ["Atom-DOS", {}, ["via", "ppia", "fdc"]],
    ])(
        "reads %s's devices, each alone as among the rest, refusing one it lacks",
        async (model, opts, devices) => {
            const session = await bootedSession(model, opts);
            const all = session.inspectHardware();
            const crtcRefusal = devices.includes("crtc") ? [] : [session.inspectHardware.bind(session, "crtc")];
            const each = Object.fromEntries(devices.map((device) => [device, session.inspectHardware(device)]));
            const refusal = () => session.inspectHardware("hal9000");
            session.destroy();

            expect(Object.keys(all)).toEqual(devices);
            expect(JSON.parse(JSON.stringify(all))).toEqual(all);
            expect(each).toEqual(all);
            expect(refusal).toThrow(`has no device "hal9000"; it has ${devices.join(", ")}`);
            for (const absent of crtcRefusal) expect(absent).toThrow(/no device "crtc"/);
        },
        BootTimeout,
    );

    describe("changes nothing the machine does", () => {
        const RunCycles = 3 * CyclesPerSecond;
        const InspectEveryCycles = 9973;

        async function runWithKeyHeld(model, opts, inspect) {
            const session = await bootedSession(model, opts);
            const run = async (cycles) => {
                for (let ran = 0; ran < cycles; ran += InspectEveryCycles) {
                    await session.runFor(InspectEveryCycles);
                    if (inspect) session.inspectHardware();
                }
            };
            session.keyDown("KeyA");
            await run(RunCycles);
            session.keyUp("KeyA");
            await run(RunCycles);
            // Reading catches the VIAs' counters up to now, as the machine's next access to them would.
            const last = session.inspectHardware();
            const { machine } = session.snapshot({ includeRoms: false });
            const screen = session.drainOutput().screenText;
            session.destroy();
            return { last, machine, screen };
        }

        it.each([
            ["B-DFS1.2", {}],
            ["Master", { tube: true, hasVideoNula: true }],
        ])(
            "on a %s, read throughout a key press",
            async (model, opts) => {
                const [read, unread] = [
                    await runWithKeyHeld(model, opts, true),
                    await runWithKeyHeld(model, opts, false),
                ];
                expect(read.screen).toContain("A");
                expect(read).toEqual(unread);
            },
            4 * BootTimeout,
        );
    });
});
