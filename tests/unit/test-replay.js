import { describe, expect, it } from "vitest";

import { finished, ReplayHistory, resetFromHost, snapshotCycle } from "../../src/replay.js";
import { cpuMoment, cycleCount } from "../../src/lockstep.js";
import { snapshotToJSON } from "../../src/snapshot.js";
import { fake6502 } from "../../src/fake6502.js";
import { findModel } from "../../src/models.js";
import { NoReplayHooks } from "../../src/6502.js";
import { singleStep } from "../helpers/single-step.js";
import { loadBytes } from "./helpers.js";
import { MemoryStore } from "../helpers/vdfs.js";
import { bankView, PagedView, ShadowView } from "../../src/paging.js";

const CallAt = 0x2000;
const SubroutineAt = 0x3000;
// JSR $3000, and at $3000 about three seconds of delay (17 times round 256 * 256 DEX/BNE) and RTS.
const Call = [0x20, 0x00, 0x30, 0xea];
const LongSubroutine = [0xa9, 0x11, 0x85, 0x70, 0xa0, 0x00, 0xa2, 0x00, 0xca, 0xd0, 0xfd, 0x88, 0xd0, 0xf8, 0xc6];
const LongSubroutineEnd = [0x70, 0xd0, 0xf2, 0x60];
const ReturnAt = SubroutineAt + LongSubroutine.length + LongSubroutineEnd.length - 1;

const WriterAt = 0x2000;
const Written = 0x3000;
const WrittenValue = 0x42;
const IdleAt = WriterAt + 3;
// STA $3000, then NOP and JMP back to it for ever, A holding $42.
const WriteThenIdle = [0x8d, 0x00, 0x30, 0xea, 0x4c, IdleAt & 0xff, IdleAt >>> 8];
const EditedValue = 0x99;
const SomeCycles = 5000;
const Acccon = 0xfe34;
const AccconShadow = 0x04;
const MainWriteAt = 0x2000;
// On a Master: $11 to $3000 in main RAM, $22 to $3000 in shadow RAM, then main again, and idle.
const MainThenShadowThenIdle = [
    ...[0xa9, 0x11, 0x8d, 0x00, 0x30],
    ...[0xa9, AccconShadow, 0x8d, Acccon & 0xff, Acccon >>> 8, 0xa9, 0x22, 0x8d, 0x00, 0x30],
    ...[0xa9, 0x00, 0x8d, Acccon & 0xff, Acccon >>> 8],
];
const ShadowIdleAt = MainWriteAt + MainThenShadowThenIdle.length;
const JmpToItself = [0x4c, ShadowIdleAt & 0xff, ShadowIdleAt >>> 8];
const TestRefusal = "a refusal the test made";
const UserViaDdrb = 0xfe62;
const RomSel = 0xfe30;
const SidewaysByte = 0x8000;
const WrittenBank = 4;
const BasicBank = 15;
// On a B: $33 to $8000 in sideways RAM bank 4, then bank 5 paged in.
const BankWriteThenOtherBank = [
    ...[0xa9, WrittenBank, 0x8d, RomSel & 0xff, RomSel >>> 8, 0xa9, 0x33, 0x8d, 0x00, 0x80],
    ...[0xa9, WrittenBank + 1, 0x8d, RomSel & 0xff, RomSel >>> 8],
];
const RomAddress = 0xc000;
const OtherPagingHalf = 256;
const QuarterSecond = 500000;
const EmptyStack = 0xff;
const JmpTo = (at) => [0x4c, at & 0xff, at >>> 8];
const JsrTo = (at) => [0x20, at & 0xff, at >>> 8];
const StackAt = (s) => [0xa2, s, 0x9a];
const TxsAt = CallAt + 2;
const OuterAt = CallAt + StackAt(0).length;
const InnerAt = 0x2100;
const SpinAt = 0x2200;
const MovedStack = 0xf0;
const CallFrame = (site, routine) =>
    expect.objectContaining({ kind: "JSR", site, routine, siteBank: undefined, routineBank: undefined });

// A tape that plays forever, giving the PPIA nothing.
const SilentTape = { poll: () => 1000, rewind: () => {} };

async function machineAt(pc, options) {
    const cpu = fake6502(options.model ?? null, options);
    await cpu.initialise();
    cpu.pc = pc;
    return cpu;
}

function runTo(cpu, address) {
    const hook = cpu.debugInstruction.add((pc) => pc === address);
    cpu.targetCycles = cpu.currentCycles;
    while (cpu.execute(cpu.model.cyclesPerSecond));
    hook.remove();
}

function runFor(cpu, cycles) {
    cpu.targetCycles = cpu.currentCycles;
    cpu.execute(cycles);
}

const take = (history) => history.taken(history.cpu.snapshotState(), null);
const takeAndRun = (history) => {
    take(history);
    runFor(history.cpu, SomeCycles);
};
const writeAndIdle = (cpu) => runTo(cpu, IdleAt);
const instructionWrite = { pc: WriterAt, value: WrittenValue };

describe("Finding the last write to a byte", () => {
    it.each([
        [
            "in the newest stretch",
            (cpu, history) => {
                take(history);
                writeAndIdle(cpu);
            },
            { write: instructionWrite, stoppedBy: null },
        ],
        [
            "in an older stretch",
            (cpu, history) => {
                take(history);
                writeAndIdle(cpu);
                take(history);
                runFor(cpu, SomeCycles);
            },
            { write: instructionWrite, stoppedBy: null },
        ],
        [
            "by a memory panel edit",
            (cpu, history) => {
                take(history);
                writeAndIdle(cpu);
                runFor(cpu, SomeCycles);
                history.log.record({ kind: "write", address: Written, value: EditedValue });
                cpu.writemem(Written, EditedValue);
                runFor(cpu, SomeCycles);
            },
            { write: { pc: null, value: EditedValue }, stoppedBy: null },
        ],
        [
            "nowhere the history reaches",
            (cpu, history) => {
                writeAndIdle(cpu);
                take(history);
                runFor(cpu, SomeCycles);
            },
            { write: null, stoppedBy: null, searchedFrom: 0 },
        ],
        [
            "nowhere a search can reach, past a refusal",
            (cpu, history) => {
                take(history);
                writeAndIdle(cpu);
                history.log.refuse(TestRefusal);
                runFor(cpu, SomeCycles);
                take(history);
                runFor(cpu, SomeCycles);
            },
            { write: null, stoppedBy: TestRefusal, searchedFrom: 1 },
        ],
    ])("is found %s, leaving the machine be", async (_, run, expected) => {
        const cpu = await machineAt(WriterAt, {});
        loadBytes(cpu, WriterAt, WriteThenIdle);
        cpu.a = WrittenValue;
        const history = new ReplayHistory(cpu);
        run(cpu, history);
        // As an instruction fetched where the Master's ACCCON E bit maps shadow RAM would leave it.
        cpu.memStatOffset = OtherPagingHalf;
        const before = snapshotToJSON(cpu.snapshotState());
        const moment = cpuMoment(cpu);
        const { write, searched, stoppedBy } = finished(history.lastWrite(Written, PagedView));
        expect(snapshotToJSON(cpu.snapshotState())).toEqual(before);
        expect(cpuMoment(cpu)).toBe(moment);
        expect(cpu.memStatOffset).toBe(OtherPagingHalf);
        expect(stoppedBy).toBe(expected.stoppedBy);
        if (expected.write === null) {
            expect(write).toBeNull();
            const [from] = history.snapshots().slice(expected.searchedFrom);
            expect(searched).toBe(cycleCount(cpu) - snapshotCycle(cpu, from));
            return;
        }
        expect(write).toMatchObject(expected.write);
        if (write.pc === null) return;
        expect(history.stepBackTo(write.cycle)).toBeNull();
        expect(cpu.pc).toBe(WriterAt);
        singleStep(cpu);
        expect(cpu.peekmem(Written)).toBe(WrittenValue);
    });

    it.each([
        [
            "on a Master paged as now, the main RAM's, not the shadow RAM's a later write at the address reached",
            "Master",
            [...MainThenShadowThenIdle, ...JmpToItself],
            Written,
            PagedView,
            { pc: MainWriteAt + 2, value: 0x11 },
        ],
        [
            "on a Master, the shadow RAM's, though main RAM is paged in now",
            "Master",
            [...MainThenShadowThenIdle, ...JmpToItself],
            Written,
            ShadowView,
            { pc: MainWriteAt + 12, value: 0x22 },
        ],
        [
            "a sideways RAM bank's, though another is paged in now",
            "B-DFS1.2",
            [...BankWriteThenOtherBank, ...JmpToItself],
            SidewaysByte,
            bankView(WrittenBank),
            { pc: MainWriteAt + 7, value: 0x33 },
        ],
        [
            "a device register's, as written to its address",
            "B-DFS1.2",
            [0xa9, 0x5a, 0x8d, UserViaDdrb & 0xff, UserViaDdrb >>> 8, ...JmpToItself],
            UserViaDdrb,
            PagedView,
            { pc: MainWriteAt + 2, value: 0x5a },
        ],
    ])("is of the byte the view shows: %s", async (_, model, code, address, view, expected) => {
        const cpu = await machineAt(MainWriteAt, { model: findModel(model) });
        loadBytes(cpu, MainWriteAt, code);
        const history = new ReplayHistory(cpu);
        take(history);
        runTo(cpu, MainWriteAt + code.length - JmpToItself.length);
        expect(finished(history.lastWrite(address, view)).write).toMatchObject(expected);
    });

    it.each([
        [
            "with no history to search",
            () => {},
            (history) => history.lastWrite(Written, PagedView),
            /no history to search/,
        ],
        [
            "past a refusal in the newest stretch",
            (history) => {
                takeAndRun(history);
                history.log.refuse(TestRefusal);
            },
            (history) => history.lastWrite(Written, PagedView),
            /The search cannot go back past a refusal the test made/,
        ],
        [
            "for the call stack past a refusal in the newest stretch",
            (history) => {
                takeAndRun(history);
                history.log.refuse(TestRefusal);
            },
            (history) => history.callStack(),
            /The search cannot go back past a refusal the test made/,
        ],
        ["of ROM", takeAndRun, (history) => history.lastWrite(RomAddress, PagedView), /That is ROM/],
        [
            "of a sideways ROM bank",
            takeAndRun,
            (history) => history.lastWrite(SidewaysByte, bankView(BasicBank)),
            /That is ROM/,
        ],
        [
            "when the run since the newest snapshot cannot be repeated",
            (history) => {
                takeAndRun(history);
                history.cpu.writemem(Written, EditedValue);
            },
            (history) => history.lastWrite(Written, PagedView),
            /could not repeat/,
        ],
    ])("refuses a search %s, leaving the machine be", async (_, set, search, why) => {
        const cpu = await machineAt(WriterAt, { model: findModel("B-DFS1.2") });
        loadBytes(cpu, WriterAt, WriteThenIdle);
        const history = new ReplayHistory(cpu);
        set(history);
        const before = snapshotToJSON(cpu.snapshotState());
        expect(finished(search(history)).refusal).toMatch(why);
        expect(snapshotToJSON(cpu.snapshotState())).toEqual(before);
    });

    it.each([
        ["now or later", (cpu) => cycleCount(cpu), /not before where the machine is now/],
        ["before the oldest snapshot", (cpu, before) => before, /further back than the machine keeps/],
    ])("refuses a step back to a cycle %s", async (_, cycle, why) => {
        const cpu = await machineAt(WriterAt, {});
        loadBytes(cpu, WriterAt, WriteThenIdle);
        const before = cycleCount(cpu);
        runFor(cpu, SomeCycles);
        const history = new ReplayHistory(cpu);
        take(history);
        runFor(cpu, SomeCycles);
        expect(history.stepBackTo(cycle(cpu, before))).toMatch(why);
    });

    const moveOns = [
        ["run on", (cpu) => runFor(cpu, SomeCycles)],
        [
            "had a device register written",
            (cpu) => {
                cpu.inputLog.record({ kind: "write", address: UserViaDdrb, value: EditedValue });
                cpu.writemem(UserViaDdrb, EditedValue);
            },
        ],
    ];
    const searches = [
        ["searching back", (history) => history.lastWrite(Written, PagedView)],
        ["replaying forward", (history) => history.replayForward(0, cycleCount(history.cpu), { hooks: NoReplayHooks })],
    ];
    it.each(searches.flatMap(([how, start]) => moveOns.map(([moved, moveOn]) => [how, moved, start, moveOn])))(
        "%s stops, as it was left between stretches, once the machine has %s",
        async (_, __, start, moveOn) => {
            const cpu = await machineAt(WriterAt, { model: findModel("B-DFS1.2") });
            loadBytes(cpu, WriterAt, WriteThenIdle);
            const history = new ReplayHistory(cpu);
            writeAndIdle(cpu);
            take(history);
            runFor(cpu, SomeCycles);
            take(history);
            runFor(cpu, SomeCycles);
            const before = snapshotToJSON(cpu.snapshotState());
            const search = start(history);
            expect(search.next().done).toBe(false);
            expect(snapshotToJSON(cpu.snapshotState())).toEqual(before);
            moveOn(cpu);
            const movedOn = snapshotToJSON(cpu.snapshotState());
            expect(search.next().value.refusal).toMatch(/moved on/);
            expect(snapshotToJSON(cpu.snapshotState())).toEqual(movedOn);
        },
    );
});

describe("ReplayHistory", () => {
    it("puts the device and the filing system back as the snapshot had them when the machine lands on it", async () => {
        const cpu = await machineAt(CallAt, { model: findModel("B-DFS1.2"), vdfsStore: new MemoryStore() });
        loadBytes(cpu, CallAt, Call);
        const history = new ReplayHistory(cpu);
        cpu.writemem(0xfc60 + 1, 7);
        const snapshot = cpu.snapshotState();
        history.taken(snapshot, null);
        cpu.vdfs.selected = true;
        cpu.vdfs.directory = ["SUB"];
        cpu.writemem(0xfc60 + 1, 9);
        history.landAt(snapshot);
        expect(cpu.vdfs).toMatchObject({ selected: false, directory: [] });
        expect(cpu.vdfs.snapshotState().ports.inputs.a).toBe(7);
    });

    it.each([
        ["with Econet fitted", { econet: true }, () => {}, /Econet/],
        [
            "with a folder served as VDFS",
            { model: findModel("B-DFS1.2"), vdfsStore: new MemoryStore() },
            () => {},
            /VDFS/,
        ],
        ["while the cassette motor runs", {}, (cpu) => cpu.acia.setMotor(true), /cassette motor runs/],
        [
            "while an Atom's tape plays",
            { model: findModel("Atom") },
            (cpu) => {
                cpu.atomppia.setTape(SilentTape);
                cpu.atomppia.pressPlay();
            },
            /cassette motor runs/,
        ],
    ])("refuses to step back %s", async (_, options, set, why) => {
        const cpu = await machineAt(CallAt, options);
        loadBytes(cpu, CallAt, Call);
        const history = new ReplayHistory(cpu);
        history.taken(cpu.snapshotState(), null);
        set(cpu);
        singleStep(cpu);
        expect(history.stepBack(false)).toMatch(why);
        expect(cpu.pc).toBe(SubroutineAt);
    });

    it("gives up looking for the call it is to step back over more than two seconds back, leaving the machine be", async () => {
        const cpu = await machineAt(CallAt, {});
        loadBytes(cpu, CallAt, Call);
        loadBytes(cpu, SubroutineAt, [...LongSubroutine, ...LongSubroutineEnd]);
        const history = new ReplayHistory(cpu);
        history.taken(cpu.snapshotState(), null);
        runTo(cpu, ReturnAt);
        history.taken(cpu.snapshotState(), null);
        singleStep(cpu);
        expect(cpu.pc).toBe(CallAt + 3);
        expect(history.stepBack(true)).toMatch(/found no call this returned from in the last 2 seconds/);
        expect(cpu.pc).toBe(CallAt + 3);
        expect(history.stepBack(false)).toBeNull();
        expect(cpu.pc).toBe(ReturnAt);
    });

    it.each([
        [
            "as far back as the history goes, past two snapshots at one cycle",
            (history) => {
                for (let i = 0; i < 2; i++) {
                    take(history);
                    take(history);
                    runFor(history.cpu, QuarterSecond);
                }
            },
            /found no call or interrupt .* in the last \d+ cycles \(500\.0 ms\), and that is as far back as the history goes\.$/,
        ],
        [
            "back to an input no replay can put back",
            (history) => {
                take(history);
                history.log.refuse(TestRefusal);
                runFor(history.cpu, QuarterSecond);
                take(history);
                runFor(history.cpu, QuarterSecond);
            },
            /found no call or interrupt .* in the last \d+ cycles \(250\.0 ms\), and cannot go back past a refusal the test made\.$/,
        ],
        [
            "nowhere, at once, with the stack empty",
            (history) => {
                history.cpu.s = EmptyStack;
                take(history);
                runFor(history.cpu, QuarterSecond);
            },
            /^There is no call or interrupt to step back out of: the stack is empty \(S is &FF\)\.$/,
        ],
    ])("says how far back a step back out looked, %s, leaving the machine be", async (_, setUp, why) => {
        const cpu = await machineAt(CallAt, {});
        loadBytes(cpu, CallAt, JmpTo(CallAt));
        const history = new ReplayHistory(cpu);
        setUp(history);
        const before = snapshotToJSON(cpu.snapshotState());
        expect(finished(history.stepBackOut())).toMatch(why);
        expect(snapshotToJSON(cpu.snapshotState())).toEqual(before);
    });

    it("reverse continues to a watch hit on the last instruction before a snapshot, where that snapshot was taken", async () => {
        const cpu = await machineAt(WriterAt, {});
        loadBytes(cpu, WriterAt, WriteThenIdle);
        const history = new ReplayHistory(cpu);
        take(history);
        singleStep(cpu);
        const afterWrite = cycleCount(cpu);
        takeAndRun(history);
        cpu.breakpoints.add({ kind: "write", start: Written });
        expect(finished(history.reverseContinue())).toBeNull();
        expect([cpu.pc, cycleCount(cpu)]).toEqual([IdleAt, afterWrite]);
    });
});

describe("Resetting from the host", () => {
    const keyHeld = async () => {
        const cpu = await machineAt(WriterAt, { model: findModel("B-DFS1.2") });
        cpu.keyboardInterface.keyDownRaw(cpu.model.keys.A);
        return cpu;
    };

    it.each([
        ["soft", false, ["reset"], 1],
        ["hard", true, [], 0],
    ])("a %s reset goes in the log as %j and keeps %i snapshots", async (_, hard, logged, kept) => {
        const cpu = await keyHeld();
        const history = new ReplayHistory(cpu);
        take(history);
        resetFromHost(cpu, hard, () => history.restart());
        expect(cpu.inputLog.inputs.map(({ input }) => input.kind)).toEqual(logged);
        expect(history.snapshots()).toHaveLength(kept);
    });

    it("starts the log from the same keys whether the history is forgotten before a hard reset or after", async () => {
        const forgottenFirst = new ReplayHistory(await keyHeld());
        forgottenFirst.restart();
        forgottenFirst.cpu.reset(true);
        const resetFirst = new ReplayHistory(await keyHeld());
        resetFromHost(resetFirst.cpu, true, () => resetFirst.restart());
        expect(resetFirst.log.base).toEqual(forgottenFirst.log.base);
        const noKeys = await machineAt(WriterAt, { model: findModel("B-DFS1.2") });
        expect(resetFirst.log.base.keyboard).not.toEqual(noKeys.keyboardInterface.keyboardState());
    });
});

describe("Finding the call stack", () => {
    // From CallAt: S set to `s`, JSR InnerAt, which does JSR SpinAt, which spins.
    async function nestedCalls(s) {
        const cpu = await machineAt(CallAt, {});
        loadBytes(cpu, CallAt, [...StackAt(s), ...JsrTo(InnerAt)]);
        loadBytes(cpu, InnerAt, JsrTo(SpinAt));
        loadBytes(cpu, SpinAt, JmpTo(SpinAt));
        return { cpu, history: new ReplayHistory(cpu) };
    }

    const inner = CallFrame(InnerAt, SpinAt);
    const outer = CallFrame(OuterAt, InnerAt);
    it.each([
        [
            "back to where the stack was empty",
            EmptyStack,
            take,
            { frames: [inner, outer], accounted: true, txsAt: null },
        ],
        ["back to a TXS that moved it", MovedStack, take, { frames: [inner, outer], accounted: true, txsAt: TxsAt }],
        [
            "as far back as the history goes, which the outer call is before",
            EmptyStack,
            () => {},
            { frames: [inner], accounted: false, stoppedBy: null },
        ],
        [
            "back to a refusal",
            EmptyStack,
            (history) => {
                take(history);
                singleStep(history.cpu);
                history.log.refuse(TestRefusal);
            },
            { frames: [inner], accounted: false, stoppedBy: TestRefusal },
        ],
    ])("is found %s, the innermost first, leaving the machine be", async (_, s, setUp, expected) => {
        const { cpu, history } = await nestedCalls(s);
        setUp(history);
        runTo(cpu, InnerAt);
        takeAndRun(history);
        const before = snapshotToJSON(cpu.snapshotState());
        const moment = cpuMoment(cpu);
        const search = history.callStack();
        const shownBetween = [];
        let step;
        while (!(step = search.next()).done) {
            shownBetween.push([...step.value]);
            expect(snapshotToJSON(cpu.snapshotState())).toEqual(before);
        }
        expect(step.value).toEqual(expect.objectContaining(expected));
        expect(shownBetween[0]).toEqual([inner]);
        expect(snapshotToJSON(cpu.snapshotState())).toEqual(before);
        expect(cpuMoment(cpu)).toBe(moment);
    });

    it.each([
        [
            "deeper, the stack moved where the newest stretch ends",
            0xe0,
            { frames: [], accounted: true, txsAt: SpinAt + 2 },
        ],
        ["higher, dropping the frame it moved above", 0xfd, { frames: [outer], accounted: true, txsAt: null }],
    ])("goes back past a TXS that moved the stack only if it moved it %s", async (_, s, expected) => {
        const { cpu, history } = await nestedCalls(EmptyStack);
        loadBytes(cpu, SpinAt, [...StackAt(s), ...JmpTo(SpinAt + StackAt(s).length)]);
        take(history);
        runTo(cpu, SpinAt + StackAt(s).length);
        expect(finished(history.callStack())).toEqual(expect.objectContaining(expected));
    });

    it("is empty, at once, with the stack empty", async () => {
        const { cpu, history } = await nestedCalls(EmptyStack);
        takeAndRun(history);
        cpu.s = EmptyStack;
        expect(history.callStack().next()).toEqual({
            done: true,
            value: expect.objectContaining({ frames: [], accounted: true }),
        });
    });
});
