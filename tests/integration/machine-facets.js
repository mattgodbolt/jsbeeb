import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { basicRom, LanguageRomNumber, lineHolding, readPointers, readWait, romTitle } from "../../src/exports/basic.js";
import { BootTimeout, bootedSession } from "../helpers/machine-session.js";

const Program = 0x2000;
const Andy = { bank: "andy" };
const Stop = 2_000_000;
const Screen = 0x7f00;

const callProgram = async (session, code) => {
    session.memory.write(Program, code);
    await session.type(`CALL &${Program.toString(16)}`);
    await session.runFor(Stop);
};

describe.each(["B-DFS1.2", "Master"])("the facets of a %s", (model) => {
    let session;

    beforeAll(async () => {
        session = await bootedSession(model);
    }, BootTimeout);

    afterAll(() => session.destroy());

    it("peeks at what it wrote, a byte or a range, round the top of memory too", () => {
        const { memory } = session;
        memory.write(Program, [1, 2, 3]);
        const { peek } = memory;
        expect([peek(Program + 1), [...memory.peekRange(Program, 3)], [...memory.read(Program, 3)]]).toEqual([
            2,
            [1, 2, 3],
            [1, 2, 3],
        ]);
        expect(memory.peekRange(0xffff, 2)[1]).toBe(peek(0));
    });

    it("finds the language's bank, its ROM and what the others hold", () => {
        const { memory } = session;
        const bank = memory.bankPagedBy(memory.peek(LanguageRomNumber));
        const rom = memory.peekRange(0x8000, 0x4000, { bank });
        expect(romTitle(rom)).toBe("BASIC");
        expect(memory.banks().find((held) => held.bank === bank).holds).toMatch(/^BASIC/);
        expect([memory.bankAt(0x7fff), memory.bankAt(0xbfff), memory.bankAt(0xc000)]).toEqual([null, bank, null]);
    });

    it("sets the registers given and leaves the rest", () => {
        const before = session.registers();
        session.setRegisters({ a: 0x142, x: 7 });
        const { a, x, y, pc, p } = session.registers();
        expect({ a, x, y, pc, p }).toEqual({ a: 0x42, x: 7, y: before.y, pc: before.pc, p: before.p });
        expect(() => session.setRegisters({ sp: 1 })).toThrow("Unknown registers: sp");
    });

    it("stops at a breakpoint set on the address `pc` is moved to", async () => {
        const Elsewhere = Program + 0x100;
        session.memory.write(Elsewhere, [0x60]);
        const ids = [Program, Elsewhere].map((at) => session.addBreakpoint("execute", at));
        await callProgram(session, [0x60]);
        session.setRegisters({ pc: Elsewhere });
        session.resetBreakpointHits();
        await session.runFor(Stop);
        expect([session.hitBreakpoint()?.id, session.registers().pc]).toEqual([ids[1], Elsewhere]);
        ids.forEach((id) => session.removeBreakpoint(id));
        await session.runFor(Stop);
    });

    it("says whether any listener is still attached", () => {
        const { debug } = session;
        const hooks = [debug.onWrite(() => {}), debug.onInstruction(() => {})];
        expect(debug.listening).toBe(true);
        hooks[0].remove();
        hooks[0].remove();
        expect(debug.listening).toBe(true);
        hooks[1].remove();
        expect(debug.listening).toBe(false);
    });

    it("counts one more vsync when asked for one", async () => {
        const VsyncCounter = 0x0240;
        const state = session.snapshot();
        const countedDown = async () => {
            session.restore(state);
            const before = session.memory.peek(VsyncCounter);
            await session.runFor(1000);
            return (before - session.memory.peek(VsyncCounter)) & 0xff;
        };
        const alone = await countedDown();
        session.restore(state);
        const before = session.memory.peek(VsyncCounter);
        session.debug.vsync();
        await session.runFor(1000);
        expect((before - session.memory.peek(VsyncCounter)) & 0xff).toBe(alone + 1);
    });

    it("gives both edges when asked during a frame's own vsync", async () => {
        const { sysvia } = session.processor;
        while (!sysvia.ca1) await session.runFor(100);
        const setca1 = vi.spyOn(sysvia, "setca1");
        session.debug.vsync();
        expect(setca1.mock.calls).toEqual([[false], [true]]);
        expect(sysvia.ca1).toBe(true);
    });

    it.each([
        ["a vsync", () => session.debug.vsync()],
        ["a bank loaded", () => session.memory.loadBank(model === "Master" ? 4 : 0, [])],
    ])("will not step back over %s", async (_, act) => {
        session.keepHistory();
        await session.runFor(Stop);
        act();
        await session.runFor(100);
        expect(session.stepBack()).toContain("cannot go back past");
        session.keepHistory({ recent: 0, seconds: 0 });
    });

    it("loads a sideways bank over all it held", () => {
        const { memory } = session;
        const bank = model === "Master" ? 4 : 0;
        memory.loadBank(bank, new Uint8Array(0x4000).fill(1));
        memory.loadBank(bank, new Uint8Array([2, 3]).buffer);
        expect([...memory.peekRange(0x8000, 4, { bank })]).toEqual([2, 3, 0, 0]);
        expect([...memory.peekRange(0xbfff, 1, { bank })]).toEqual([0]);
        expect(() => memory.loadBank(bank, new Uint8Array(0x4001))).toThrow(RangeError);
        expect(() => memory.loadBank(16, [])).toThrow();
    });

    it.each([
        ["setBreak(false)", () => session.keyboard.setBreak(false)],
        ["releaseAll", () => session.keyboard.releaseAll()],
        ["releaseAllKeys", () => session.releaseAllKeys()],
        ["a change of layout", () => (session.keyboard.layout = "physical")],
        ["typing", () => session.keyboard.type("")],
    ])("holds BREAK down until %s", async (_, letGo) => {
        const marker = () => session.memory.peek(Program);
        const spin = [0xee, Program & 0xff, Program >> 8, 0x4c, 0x01, Program >> 8];
        session.memory.write(Program + 1, spin);
        session.setRegisters({ pc: Program + 1 });
        session.keyboard.setBreak(true);
        await session.runFor(Stop);
        session.drainOutput();
        const stuck = marker();
        await session.runFor(Stop);
        expect(marker()).toBe(stuck);
        await letGo();
        expect((await session.runUntilPrompt()).screenText).toContain("BASIC");
    });

    it("tells of instructions, writes and interrupts until removed", async () => {
        const told = { instructions: [], writes: [], interrupts: new Set() };
        const hooks = [
            session.debug.onInstruction((pc) => {
                if (pc >= Program && pc < Program + 6) told.instructions.push(pc);
                // A breakpoint handler's true would stop the machine.
                return true;
            }),
            session.debug.onWrite((address, value, pc) => {
                if (address === 0x70) told.writes.push([value, pc]);
            }),
            session.debug.onInterrupt((kind) => told.interrupts.add(kind)),
        ];
        const code = [0xa9, 0x5a, 0x85, 0x70, 0x60]; // LDA #&5A, STA &70, RTS
        await callProgram(session, code);
        for (const { remove } of [...hooks, ...hooks]) remove();
        await callProgram(session, code);
        expect(told).toEqual({
            instructions: [Program, Program + 2, Program + 4],
            writes: [[0x5a, Program + 4]],
            interrupts: new Set(["irq"]),
        });
    });

    it("disassembles what is in memory, or the bytes given in its place", () => {
        session.memory.write(Program, [0xa9, 0x5a]);
        expect(session.debug.disassemble(Program)).toEqual({ text: "LDA #$5a", next: Program + 2 });
        expect(session.debug.disassemble(Program, { bytes: [0x60] })).toEqual({ text: "RTS", next: Program + 1 });
    });

    it("says what a program waits for", async () => {
        const { memory } = session;
        await session.loadBasic("10 A=GET");
        await session.type("RUN");
        await session.runFor(Stop);
        const bank = memory.bankPagedBy(memory.peek(LanguageRomNumber));
        const { keywords } = basicRom(memory.peekRange(0x8000, 0x4000, { bank }));
        const { page, reading } = readPointers(memory.peek);
        expect(readWait(session, lineHolding(memory.peek, page, reading), keywords)).toEqual({
            kind: "keyboard",
            keyword: "GET",
        });
        await session.type(" ");
    });
});

describe("a Master's paged memory", () => {
    let session;

    beforeAll(async () => {
        session = await bootedSession("Master");
    }, BootTimeout);

    afterAll(() => session.destroy());

    it.each([
        ["ANDY", 0x8000, Andy],
        ["shadow RAM", 0x3000, { shadow: true }],
        ["main RAM", 0x3000, { shadow: false }],
        ["a sideways bank", 0x8000, { bank: 4 }],
    ])("writes, reads and peeks at %s, and leaves the map as it was", (_what, address, where) => {
        const before = session.pagingState();
        session.memory.write(address, [0x12, 0x34], where);
        expect([...session.memory.read(address, 2, where)]).toEqual([0x12, 0x34]);
        expect([...session.memory.peekRange(address, 2, where)]).toEqual([0x12, 0x34]);
        expect(session.pagingState()).toEqual(before);
    });

    it("reaches the RAM asked for even when stopped in the VDU driver, which sees the screen", async () => {
        const { memory } = session;
        await session.type("MODE 129");
        await session.runFor(Stop);
        memory.write(Screen, [0x11], { shadow: false });
        memory.write(Screen, [0x22], { shadow: true });
        const inVduDriver = session.addBreakpoint("execute", 0xc000, { end: 0xdfff });
        await session.type('PRINT "X"');
        if (!session.hitBreakpoint()) await session.runFor(Stop);
        expect(session.registers().pc >>> 13).toBe(6);
        for (const [shadow, value] of [
            [false, 0x11],
            [true, 0x22],
        ]) {
            expect([memory.read(Screen, 1, { shadow })[0], memory.peek(Screen, { shadow })]).toEqual([value, value]);
            memory.write(Screen, [value + 1], { shadow });
            expect(memory.peek(Screen, { shadow })).toBe(value + 1);
        }
        session.removeBreakpoint(inVduDriver);
        await session.runFor(Stop);
    });

    it("says where the program sees shadow RAM", async () => {
        const { memory } = session;
        await session.type("MODE 129");
        await session.runUntilPrompt();
        const acccon = memory.peek(0xfe34);
        memory.write(0xfe34, [acccon | 4]);
        expect([memory.shadowAt(0x2fff), memory.shadowAt(0x3000), memory.shadowAt(0x8000)]).toEqual([
            false,
            true,
            false,
        ]);
        memory.write(0xfe34, [acccon & ~4]);
        expect(memory.shadowAt(0x3000)).toBe(false);
        memory.write(0xfe34, [acccon]);
    });

    it("shows shadow RAM in a shadow mode, with the mode's screen size and palette", async () => {
        await session.type("MODE 129");
        await session.runFor(Stop);
        const { crtc, palette, wrap, shadow } = session.video.state();
        expect([crtc.length, crtc[1], palette.length, wrap, shadow]).toEqual([18, 80, 16, 0x5000, true]);
    });
});

describe("memory a Model B lacks", () => {
    let session;

    beforeAll(async () => {
        session = await bootedSession();
    }, BootTimeout);

    afterAll(() => session.destroy());

    it("has no shadow RAM to see", () => {
        expect(session.memory.shadowAt(0x3000)).toBe(false);
    });

    it("is refused, but its only RAM can be asked for as main RAM", () => {
        const { memory } = session;
        for (const use of [(where) => memory.peek(0x8000, where), (where) => memory.write(0x8000, [1], where)]) {
            expect(() => use(Andy)).toThrow("Only a Master has ANDY");
            expect(() => use({ shadow: true })).toThrow("Only a Master has shadow RAM");
            expect(() => use({ bank: 16 })).toThrow(/0 to 15/);
        }
        expect(memory.peek(Program, { shadow: false })).toBe(memory.peek(Program));
    });

    it("captures the bytes sent to the sound chip until stopped", async () => {
        const capture = session.sound.capture();
        await session.type("SOUND 1,-15,100,1");
        await session.runFor(Stop);
        const written = capture.stop();
        expect(written.length).toBeGreaterThan(0);
        expect(written[0]).toEqual({ cycle: expect.any(Number), value: expect.any(Number) });
        expect(session.sound.state()).toMatchObject({ tone: expect.anything(), volume: expect.anything() });
    });
});

describe("an Atom's facets", () => {
    it(
        "have no banks, no video registers and no sound chip",
        async () => {
            const session = await bootedSession("Atom");
            expect([
                session.memory.banks(),
                session.memory.bankAt(0x8000),
                session.memory.bankPagedBy(3),
                session.video.state(),
                session.sound.state(),
            ]).toEqual([[], null, null, null, null]);
            expect(() => session.sound.capture()).toThrow("An Atom has no sound chip");
            expect(() => session.memory.loadBank(3, [])).toThrow("An Atom has no sideways banks");
            expect(() => session.debug.vsync()).toThrow("An Atom has no system VIA");
            expect(() => session.memory.peek(0x8000, { bank: 3 })).toThrow("An Atom has no sideways banks");
            expect(() => session.memory.write(0x8000, [1], { bank: 3 })).toThrow("An Atom has no sideways banks");
            session.destroy();
        },
        BootTimeout,
    );
});
