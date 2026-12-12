import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { MachineSession } from "../../src/machine-session.js";
import { NumRomBanks, RomBankBytes } from "../../src/6502.js";
import { PromptSettleCycles } from "../../src/test-machine.js";
import { BBC } from "../../src/keymap.js";
import { CoProcessor, findModel } from "../../src/models.js";
import { PageHistory } from "../../src/replay.js";
import { RepoRoot } from "./helpers.js";
import { BootTimeout, CyclesPerSecond, bootedSession } from "../helpers/machine-session.js";

describe("MachineSession tapes", () => {
    afterEach(() => vi.restoreAllMocks());
    const Welcome = path.join(RepoRoot, "public/tapes/Welcome.uef");
    const LoadCycles = 10 * CyclesPerSecond;

    const tapeDeck = (session) => session._machine.processor.tapeInterface;

    it(
        "plays a tape from bytes already read",
        async () => {
            const session = await bootedSession();
            await session.loadTape("welcome.uef", new Uint8Array(readFileSync(Welcome)));
            await session.type("*TAPE");
            await session.type('CHAIN""');
            await session.runFor(LoadCycles);
            expect(session.drainOutput().screenText).toMatch(/Loading\s+INTRO/);
            session.destroy();
        },
        BootTimeout,
    );

    it("reads a tape from its file when given no bytes", async () => {
        const fromFile = new MachineSession("B-DFS1.2");
        const fromBytes = new MachineSession("B-DFS1.2");
        await fromFile.loadTape(Welcome);
        await fromBytes.loadTape(Welcome, new Uint8Array(readFileSync(Welcome)));
        expect(tapeDeck(fromBytes).tape).toBeDefined();
        expect(tapeDeck(fromFile).tape).toEqual(tapeDeck(fromBytes).tape);
    });

    it(
        "runs an Atom's tape as soon as it is in, since its recorder has no relay",
        async () => {
            const session = new MachineSession("Atom-Tape");
            await session.initialise();
            await session.loadTape(Welcome);
            expect(tapeDeck(session).tapeRunning).toBe(true);
            session.destroy();
        },
        BootTimeout,
    );

    it("resolves an sth: tape from the archive's tape images", async () => {
        const zip = readFileSync(path.join(RepoRoot, "tests/unit/zip/test-ssd.zip"));
        const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(zip));
        const session = new MachineSession("B-DFS1.2");
        expect((await session.mediaResolver().resolve("tape", "sth:Acornsoft/Elite.zip")).name).toBe("test.ssd");
        expect(fetch).toHaveBeenCalledWith("https://bbc.xania.org/archive/sth/tapeimages/Acornsoft/Elite.zip");
    });
});

describe("MachineSession keyboard buffer", () => {
    const AutorepeatFrames = 100;
    const PastTheWait = 3 * CyclesPerSecond;
    const ReportAfterWait =
        'T%=TIME:REPEAT UNTIL TIME>T%+300:A$="":REPEAT K$=INKEY$(0):A$=A$+K$:UNTIL K$="":PRINT "<";A$;">"';

    async function keysLeftAfterHolding(session, flush) {
        await session.type(ReportAfterWait);
        session.keyDownRaw(BBC.K1);
        await session.runFrames(AutorepeatFrames);
        session.keyUpRaw(BBC.K1);
        if (flush) session.flushKeyboardBuffer();
        await session.runFor(PastTheWait);
        const { screenText } = session.drainOutput();
        return screenText.match(/<(\w*)>/)[1];
    }

    it.each(["B-DFS1.2", "Master"])(
        "%s: a held key's autorepeats wait in the buffer until it is flushed",
        async (model) => {
            const session = await bootedSession(model);
            expect(await keysLeftAfterHolding(session, false)).toMatch(/^11+$/);
            expect(await keysLeftAfterHolding(session, true)).toBe("");
            session.destroy();
        },
        BootTimeout,
    );

    it("refuses on the Atom, whose OS has no keyboard buffer", () => {
        const session = new MachineSession("Atom");
        expect(() => session.flushKeyboardBuffer()).toThrow(/Atom/);
    });
});

describe("MachineSession Econet", () => {
    async function typeAll(session, lines) {
        for (const line of lines) await session.type(line);
        return (await session.runUntilPrompt(30)).screenText;
    }

    it(
        "logs a Master on to the file server through ANFS",
        async () => {
            const session = await bootedSession("Master", { econet: true });
            expect(await typeAll(session, ["*NET", "*I AM SYST", "*CAT"])).toMatch(/Dir\. \$ .*Lib\. LIBRARY/);
            session.destroy();
        },
        BootTimeout,
    );

    it(
        "answers to the web page's station number unless given one",
        async () => {
            const session = await bootedSession("B-DFS1.2", { econet: true });
            expect(await typeAll(session, ["PRINT ?&FE18"])).toMatch(/^\s+101$/m);
            session.destroy();
        },
        BootTimeout,
    );

    it(
        "keeps the station number it is given in a Master's CMOS",
        async () => {
            const session = await bootedSession("Master", { econet: true, stationId: 42 });
            const readCmosStation = ["A%=161", "X%=0", "PRINT (USR&FFF4 AND &FF0000) DIV &10000"];
            expect(await typeAll(session, readCmosStation)).toMatch(/^\s+42$/m);
            session.destroy();
        },
        BootTimeout,
    );

    it("refuses a station number it cannot be, or one without Econet", () => {
        for (const stationId of [1, 253]) {
            expect(() => new MachineSession("B-DFS1.2", { econet: true, stationId })).not.toThrow();
        }
        for (const stationId of [0, 254, 255, 1.5, "42"]) {
            expect(() => new MachineSession("B-DFS1.2", { econet: true, stationId })).toThrow(/is not 1 to 253/);
        }
        expect(() => new MachineSession("B-DFS1.2", { stationId: 42 })).toThrow("A station number needs Econet fitted");
    });
});

const RomStart = 0x8000;
const RomTitleOffset = 9;
const RomHeaderBytes = 64;
/** A sideways ROM's title, from its header. */
const titleOf = (rom) => String.fromCharCode(...rom.slice(RomTitleOffset, rom.indexOf(0, RomTitleOffset)));
const titleIn = (session, bank) => titleOf(session.readMemory(RomStart, RomHeaderBytes, { bank }));

describe("MachineSession sideways ROMs", () => {
    it(
        "loads a bank ROM into its bank and an extra ROM into the highest free one, and *HELP lists both",
        async () => {
            const session = await bootedSession("B-DFS1.2", {
                bankRoms: [{ bank: 7, rom: "ample.rom" }],
                extraRoms: ["ats-3.0.rom"],
            });
            expect([titleIn(session, 7), titleIn(session, 13)]).toEqual(["AMPLE", "ATS"]);
            await session.type("*HELP");
            await session.runFor(CyclesPerSecond);
            const { screenText } = session.drainOutput();
            expect(screenText).toContain("AMPLE Nucleus");
            expect(screenText).toContain("ATS 3.0");
            session.destroy();
        },
        BootTimeout,
    );

    it("skips an empty ROM name, as the page does, and takes an empty OS name as the model's", async () => {
        const session = new MachineSession("B-DFS1.2", {
            extraRoms: [""],
            bankRoms: [{ bank: 7, rom: "" }],
            os: "",
        });
        await expect(session.initialise()).resolves.toBeUndefined();
        expect(session.idleAddress).toBe(findModel("B-DFS1.2").idleAddress);
        session.destroy();
    });

    it("refuses a bank the model fills already, as the page does", async () => {
        const session = new MachineSession("B-DFS1.2", { bankRoms: [{ bank: 15, rom: "ample.rom" }] });
        await expect(session.initialise()).rejects.toThrow(
            "Can't load ample.rom into ROM bank 15, which already holds BASIC.ROM",
        );
    });
});

describe("MachineSession OS image", () => {
    const Changed = "X".charCodeAt(0);
    let folder;
    beforeEach(async () => {
        folder = await mkdtemp(path.join(tmpdir(), "os-image-"));
    });
    afterEach(async () => {
        await rm(folder, { recursive: true, force: true });
    });

    const fileRef = async (name, bytes) => {
        const file = path.join(folder, name);
        await writeFile(file, bytes);
        return pathToFileURL(file).href;
    };
    // The model's own image with its banner and every bank ROM's title changed, so that what loads can be told from
    // what the model would load anyway; banks are numbered from the first the image fills.
    function changedImage(modelName, banner) {
        const image = Uint8Array.from(readFileSync(path.join(RepoRoot, "public/roms", findModel(modelName).os[0])));
        const os = image.subarray(0, RomBankBytes);
        const at = Buffer.from(os).indexOf(banner);
        expect(at, `${banner} in ${modelName}'s OS`).toBeGreaterThanOrEqual(0);
        os[at] = Changed;
        const firstBank = NumRomBanks - (image.length / RomBankBytes - 1);
        const banks = [];
        for (let bank = firstBank; bank < NumRomBanks; ++bank) {
            const rom = image.subarray((bank - firstBank + 1) * RomBankBytes, (bank - firstBank + 2) * RomBankBytes);
            rom[RomTitleOffset] = Changed;
            banks.push({ bank, rom });
        }
        return { image, os, banks, banner: `X${banner.slice(1)}` };
    }

    async function expectChangedRomsBooted(session, { banner, banks }) {
        const { screenText } = await session.boot(30);
        expect(screenText).toContain(banner);
        expect(screenText).toContain("XASIC");
        await session.type("*ROMS");
        const roms = (await session.runUntilPrompt(30)).screenText;
        for (const { bank, rom } of banks) {
            expect(titleIn(session, bank), `bank ${bank}`).toBe(titleOf(rom));
            expect(roms).toContain(titleOf(rom));
        }
    }

    it.each(["Master", "MasterCompact"])(
        "loads a whole %s OS image, its bank ROMs with it",
        async (modelName) => {
            const changed = changedImage(modelName, "Acorn MOS");
            const session = new MachineSession(modelName, { os: await fileRef("os", changed.image) });
            await session.initialise();
            await expectChangedRomsBooted(session, changed);
            session.destroy();
        },
        BootTimeout,
    );

    it.each(["Master", "MasterCompact"])(
        "loads a 16K %s OS, with its bank ROMs given",
        async (modelName) => {
            const changed = changedImage(modelName, "Acorn MOS");
            const bankRoms = await Promise.all(
                changed.banks.map(async ({ bank, rom }) => ({ bank, rom: await fileRef(`bank${bank}`, rom) })),
            );
            const session = new MachineSession(modelName, { os: await fileRef("os", changed.os), bankRoms });
            await session.initialise();
            await expectChangedRomsBooted(session, changed);
            session.destroy();
        },
        BootTimeout,
    );

    it("refuses a bank ROM for a bank the OS image fills", async () => {
        const os = await fileRef("os", changedImage("Master", "Acorn MOS").image);
        const session = new MachineSession("Master", { os, bankRoms: [{ bank: 15, rom: "ample.rom" }] });
        await expect(session.initialise()).rejects.toThrow(
            `Can't load ample.rom into ROM bank 15, which already holds a ROM from ${os}`,
        );
    });

    // BASIC's language entry: the MOS enters it once on the way to the prompt, and again after a BREAK.
    const BasicEntry = 0x8000;
    // A run stops at the end of the instruction that reaches its target, a few cycles past it at most.
    const RunOvershootCycles = 8;
    const expectSettledAfter = (session, entered) => {
        expect(session.elapsedCycles - entered).toBeGreaterThanOrEqual(PromptSettleCycles);
        expect(session.elapsedCycles - entered).toBeLessThan(PromptSettleCycles + RunOvershootCycles);
    };

    it.each(["Master", "MasterCompact"])(
        "on the %s, runs to the idle address given, not the model's",
        async (modelName) => {
            const session = new MachineSession(modelName, { idleAddress: BasicEntry });
            await session.initialise();
            let entered;
            session.onExecute((pc) => {
                if (pc === BasicEntry) entered = session.elapsedCycles;
            });
            await session.boot(30);
            expectSettledAfter(session, entered);
            session.reset(false);
            await session.runUntilPrompt(30);
            expectSettledAfter(session, entered);
            session.destroy();
        },
        BootTimeout,
    );

    it("finds the idle address in the OS given", async () => {
        const session = new MachineSession("Master", {
            os: await fileRef("os", changedImage("MasterCompact", "Acorn MOS").os),
        });
        await session.initialise();
        expect(session.idleAddress).toBe(findModel("MasterCompact").idleAddress);
        session.destroy();
    });

    it(
        "boots an OS with no idle loop to find only once given its idle address",
        async () => {
            const { os } = changedImage("B-DFS1.2", "BBC Computer");
            const ref = await fileRef("os", os);
            const unbootable = new MachineSession("B-DFS1.2", { os: ref });
            await unbootable.initialise();
            await expect(unbootable.boot(30)).rejects.toThrow("Can't find where the OS waits for a key");
            unbootable.destroy();

            const session = new MachineSession("B-DFS1.2", { os: ref, idleAddress: findModel("B-DFS1.2").idleAddress });
            await session.initialise();
            const { screenText } = await session.boot(30);
            expect(screenText).toContain("XBC Computer");
            expect(screenText).toContain("Acorn DFS");
            session.destroy();
        },
        BootTimeout,
    );

    it("refuses an OS for the Atom", async () => {
        const session = new MachineSession("Atom", { os: "os.rom" });
        await expect(session.initialise()).rejects.toThrow("The Atom's OS cannot be replaced");
    });

    it.each([-1, 0x10000, 1.5, "&8000"])("refuses an idle address of %s", (idleAddress) => {
        expect(() => new MachineSession("Master", { idleAddress })).toThrow(
            `Idle address ${idleAddress} is not an address`,
        );
    });
});

describe("MachineSession CMOS", () => {
    const LanguageAndFilingSystem = 5;
    const FloppyDriveSettings = 11;
    const basicInBank4 = { bankRoms: [{ bank: 4, rom: "BASIC.ROM" }] };

    it.each([
        ["Master", basicInBank4, "PRINT ?&28C", "12"],
        ["Master", { ...basicInBank4, cmos: { initial: { [LanguageAndFilingSystem]: 0x49 } } }, "PRINT ?&28C", "4"],
        ["MasterCompact", {}, "*STATUS FDRIVE", "3"],
        ["MasterCompact", { cmos: { initial: { [FloppyDriveSettings]: 0xe1 } } }, "*STATUS FDRIVE", "1"],
    ])(
        "starts a %s given %o with the settings the MOS reports to %s as %s",
        async (model, opts, command, answer) => {
            const session = await bootedSession(model, opts);
            session.drainOutput();
            await session.type(command);
            const { screenText } = await session.runUntilPrompt();
            expect(screenText.trim().split("\n").at(-2).trim()).toBe(answer);
            session.destroy();
        },
        BootTimeout,
    );

    it("refuses a cmos option it does not know", () => {
        expect(() => new MachineSession("Master", { cmos: { load: () => null } })).toThrow(
            "Unknown cmos options: load",
        );
    });
});

describe("MachineSession fittings", () => {
    // Two Masters compared must read the same time from the host's clock, which theirs follow.
    beforeEach(() => vi.spyOn(Date, "now").mockReturnValue(Date.UTC(1986, 0, 1)));
    afterEach(() => vi.restoreAllMocks());

    async function initialised(model, opts) {
        const session = new MachineSession(model, opts);
        await session.initialise();
        return session;
    }

    it.each([
        ["Master", { tube: true }, { tube: true }],
        ["B-DFS1.2", { tube: CoProcessor.turbo65c102 }, { tube: CoProcessor.turbo65c102 }],
        ["B-DFS1.2", { hasTeletextAdaptor: true }, { teletextAdaptor: true }],
        ["B-DFS1.2", { hasVideoNula: true }, { videoNula: true }],
        ["Master", { econet: true }, { econet: {} }],
        ["Master", { econet: true, stationId: 42 }, { econet: { stationId: 42 } }],
        ["B-DFS1.2", { extraRoms: ["ample.rom"] }, { extraRoms: ["ample.rom"] }],
        ["B-DFS1.2", { bankRoms: [{ bank: 7, rom: "ample.rom" }] }, { bankRoms: [{ bank: 7, rom: "ample.rom" }] }],
    ])("a %s given %o is the same machine as one given the fittings %o", async (model, flat, fittings) => {
        const [byFlat, byGroup] = await Promise.all([initialised(model, flat), initialised(model, { fittings })]);
        expect(byGroup.coProcessor).toBe(byFlat.coProcessor);
        expect(byGroup.inspectHardware()).toEqual(byFlat.inspectHardware());
        expect(byGroup.saveSnapshot().state).toEqual(byFlat.saveSnapshot().state);
        byFlat.destroy();
        byGroup.destroy();
    });

    it.each([
        [
            { fittings: { tube: true }, hasVideoNula: true },
            "Give the fittings in `fittings` or as hasVideoNula, not both",
        ],
        [{ fittings: { hasVideoNula: true } }, "Unknown fittings options: hasVideoNula"],
        [{ fittings: { econet: { station: 3 } } }, "Unknown fittings.econet options: station"],
        [{ fitings: { tube: true } }, "Unknown MachineSession options: fitings"],
    ])("refuses %o", (opts, message) => {
        expect(() => new MachineSession("B-DFS1.2", opts)).toThrow(message);
    });

    it("refuses a model it does not know, by name", () => {
        expect(() => new MachineSession("Electron")).toThrow('There is no model called "Electron"');
    });

    it("says what it is: the model, the co-processor fitted, and the cycles in an emulated second", () => {
        const turbo = new MachineSession("Master", { tube: true, cpuMultiplier: 2 });
        const plain = new MachineSession("B-DFS1.2");
        expect([turbo.model, turbo.coProcessor, turbo.cyclesPerSecond]).toEqual([
            findModel("Master"),
            CoProcessor.turbo65c102,
            2 * CyclesPerSecond,
        ]);
        expect([plain.model, plain.coProcessor, plain.cyclesPerSecond]).toEqual([
            findModel("B-DFS1.2"),
            null,
            CyclesPerSecond,
        ]);
        expect(plain.processor.model).toBe(plain.model);
    });

    it("keeps the page's history when not told how much", async () => {
        const session = await initialised("B-DFS1.2");
        session.keepHistory();
        expect(session.historyState()).toMatchObject(PageHistory);
        session.destroy();
    });

    const differs = (name, saved, has) => new RegExp(`saved with ${name} ${saved} but this session has ${name} ${has}`);

    it.each([
        [
            "B-DFS1.2",
            {},
            "Master",
            {},
            /saved with model BBC B with 8271 \(DFS 1\.2\), os -?\d+ but this session has model BBC Master 128 \(DFS\), os /,
            "Model mismatch",
        ],
        ["Master", { tube: true }, "Master", {}, differs("coProcessor", "Tube65C102", null), "Co-processor mismatch"],
        ["Master", { econet: true, stationId: 42 }, "Master", { econet: true }, differs("econetStation", 42, 101)],
        ["B-DFS1.2", { hasVideoNula: true }, "B-DFS1.2", {}, differs("videoNula", true, false)],
        ["B-DFS1.2", { hasTeletextAdaptor: true }, "B-DFS1.2", {}, differs("teletextAdaptor", true, false)],
        ["B-DFS1.2", { vdfsFolder: tmpdir() }, "B-DFS1.2", {}, differs("vdfs", true, false)],
        ["B-DFS1.2", { os: "os01.rom" }, "B-DFS1.2", {}, differs("os", "-?\\d+", "-?\\d+")],
    ])(
        "refuses a %s's state given %o in a %s given %o, raw or from a file, changing nothing",
        async (fromModel, from, intoModel, into, why, fileWhy = why) => {
            const [saved, session] = await Promise.all([initialised(fromModel, from), initialised(intoModel, into)]);
            await saved.loadDiscImage("Welcome.ssd");
            await session.loadDiscImage("elite.ssd");
            const before = session.snapshot();

            expect(() => session.restore(saved.snapshot())).toThrow(why);
            await expect(session.loadSnapshot(saved.saveSnapshot())).rejects.toThrow(fileWhy);

            expect(session.snapshot()).toEqual(before);
            saved.destroy();
            session.destroy();
        },
    );

    it("takes a state, raw or from a file, from a session fitted the same, and leaves a fitting it does not know", async () => {
        const fitted = {
            tube: true,
            econet: true,
            stationId: 42,
            hasVideoNula: true,
            hasTeletextAdaptor: true,
            vdfsFolder: tmpdir(),
        };
        const [saved, session] = await Promise.all([initialised("Master", fitted), initialised("Master", fitted)]);
        const file = saved.saveSnapshot();

        session.restore(saved.snapshot());
        await session.loadSnapshot({ ...file, fittings: { ...file.fittings, music5000: false } });

        expect(session.saveSnapshot().state).toEqual(file.state);
        saved.destroy();
        session.destroy();
    });
});

describe("MachineSession breakpoints in sideways ROM", () => {
    const ServiceEntry = 0x8003;
    const SpareBank = 4;
    const HigherSpareBank = 5;
    const RomTitle = 0x8009;
    // The MOS ignores a ROM identical to one in a higher bank.
    const UnduplicatedTitle = 0x55;
    const ServiceWrite = 0x70;
    const RunSecs = 5;
    // A service ROM titled "T" whose service handler stores A at ServiceWrite and returns.
    // prettier-ignore
    const ServiceRom = [
        0, 0, 0, // no language entry
        0x4c, 0x0e, 0x80, // JMP &800E
        0x82, // ROM type: service, 6502
        0x0a, // copyright offset
        0x01, // version
        0x54, 0x00, // "T"
        0x28, 0x43, 0x29, // "(C)"
        0x85, ServiceWrite, // STA ServiceWrite
        0x60, // RTS
    ];

    async function sessionWithSpareRom() {
        const session = new MachineSession("B-DFS1.2");
        await session.initialise();
        session.writeMemory(0x8000, ServiceRom, { bank: SpareBank });
        session.writeMemory(0x8000, ServiceRom, { bank: HigherSpareBank });
        session.writeMemory(RomTitle, [UnduplicatedTitle], { bank: HigherSpareBank });
        return session;
    }

    it("breaks only while the bank it is given is paged in", async () => {
        const session = await sessionWithSpareRom();
        const id = session.addBreakpoint("execute", ServiceEntry, { bank: SpareBank });

        const { completed } = await session.runFor(RunSecs * CyclesPerSecond);

        expect(completed).toBe(false);
        expect(session.hitBreakpoint()).toEqual({ id, type: "execute", address: ServiceEntry, bank: SpareBank });
        expect(session.registers().pc).toBe(ServiceEntry);
        expect(session.pagingState().bank).toBe(SpareBank);
        session.destroy();
    });

    it("runs until an address in the bank it is given", async () => {
        const session = await sessionWithSpareRom();

        await session.runUntilAddress(ServiceEntry, RunSecs, { bank: SpareBank });

        expect(session.registers().pc).toBe(ServiceEntry);
        expect(session.pagingState().bank).toBe(SpareBank);
        session.destroy();
    });

    it("on a stock BBC B, breaks in socket 12 and reports it when code pages it as ROMSEL 0", async () => {
        const session = await bootedSession("B-stock");
        const ProgramAddress = 0x2000;
        const LoopAddress = ProgramAddress + 6;
        const BasicFirstByte = 0xc9;
        // prettier-ignore
        session.writeMemory(ProgramAddress, [
            0x78, // SEI
            0xa9, 0x00, // LDA #0
            0x8d, 0x30, 0xfe, // STA &FE30
            0xad, 0x00, 0x80, // LDA &8000
            0x4c, LoopAddress & 0xff, LoopAddress >> 8, // JMP LoopAddress
        ]);
        const id = session.addBreakpoint("read", 0x8000, { bank: 12 });

        await session.type(`CALL &${ProgramAddress.toString(16)}`);
        await session.runFor(RunSecs * CyclesPerSecond);

        expect(session.hitBreakpoint()).toEqual({ id, type: "read", address: 0x8000, bank: 12, value: BasicFirstByte });
        expect(session.registers().pc).toBe(LoopAddress + 3);
        expect(session.pagingState()).toEqual({ romsel: 0, bank: 12 });
        session.destroy();
    });

    it("refuses a bank that does not exist", async () => {
        const session = new MachineSession("B-DFS1.2");

        expect(() => session.addBreakpoint("execute", ServiceEntry, { bank: 16 })).toThrow("Bank 16 is not 0 to 15");
        await expect(session.runUntilAddress(ServiceEntry, RunSecs, { bank: -1 })).rejects.toThrow(
            "Bank -1 is not 0 to 15",
        );
        session.destroy();
    });

    it("refuses, on a stock BBC B, a bank no ROMSEL value reaches", async () => {
        const session = new MachineSession("B-stock");

        expect(() => session.addBreakpoint("execute", ServiceEntry, { bank: 0 })).toThrow("Bank 0 is not 12 to 15");
        expect(() => session.readMemory(0x8000, 1, { bank: 11 })).toThrow("Bank 11 is not 12 to 15");
        session.destroy();
    });
});
