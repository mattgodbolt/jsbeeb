// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Machine, buildEmulationConfig } from "../../src/web/machine.js";
import { nullIo } from "../../src/machine-spec.js";
import { findModel } from "../../src/models.js";
import { Printer } from "../../src/printer.js";
import { NoticeEvent } from "../../src/notice.js";
import { ReplayHistory } from "../../src/replay.js";
import { previewFrame } from "../../src/web/rewind-thumbnail.js";
import { IntCa1, PcrCa2High, PcrCa2Low, ViaRegister, loadBytes, teardownDom } from "./helpers.js";
import { singleStep } from "../helpers/single-step.js";

const settings = (overrides = {}) => ({
    tubeCpuMultiplier: 1,
    coProcessor: false,
    model: findModel("B-DFS1.2"),
    hasMusic5000: false,
    hasTeletextAdaptor: false,
    hasMidiInterface: false,
    hasEconet: false,
    ...overrides,
});

describe("buildEmulationConfig", () => {
    const build = (overrides = {}) =>
        buildEmulationConfig({
            settings: settings(),
            parsedQuery: {},
            keyLayout: "physical",
            cpuMultiplier: 1,
            extraRoms: [],
            bankRoms: [],
            userPort: { read: () => 0xff, write: () => {} },
            printer: {},
            ...overrides,
        });

    it("hands over the URL's ROMs, those for a named bank among them", () => {
        const bankRoms = [{ bank: 7, rom: "banked.rom" }];
        expect(build({ extraRoms: ["user.rom"], bankRoms })).toMatchObject({ bankRoms, extraRoms: ["user.rom"] });
    });

    it("hands over the VDFS store only when there is one", () => {
        const vdfsStore = {};
        expect(build({ vdfsStore }).vdfsStore).toBe(vdfsStore);
        expect(build().vdfsStore).toBeNull();
    });

    it("fits a tube only when a co-processor was asked for", () => {
        expect(build().tube).toBeNull();
        expect(build({ settings: settings({ coProcessor: true }) }).tube).toBeTruthy();
    });

    it.each([
        ["B-DFS1.2", true],
        ["Master", true],
        ["MasterCompact", false],
        ["Atom-Tape", false],
    ])("fits the co-processor and the 1MHz bus's fittings to the %s only if it takes them", (name, takes) => {
        const asked = { coProcessor: true, hasMusic5000: true, hasTeletextAdaptor: true, hasMidiInterface: true };
        const built = build({ settings: settings({ ...asked, model: findModel(name) }) });
        expect({
            tube: !!built.tube,
            hasMusic5000: built.hasMusic5000,
            hasTeletextAdaptor: built.hasTeletextAdaptor,
            hasMidiInterface: built.hasMidiInterface,
        }).toEqual({ tube: takes, hasMusic5000: takes, hasTeletextAdaptor: takes, hasMidiInterface: takes });
    });

    it("hands the selected MIDI address to the processor", () => {
        const built = build({ settings: settings({ hasMidiInterface: true, midiAddress: 0xfc80 }) });
        expect(built).toMatchObject({ hasMidiInterface: true, midiAddress: 0xfc80 });
    });

    it("hands the selected MIDI interrupt pin to the processor", () => {
        const built = build({ settings: settings({ hasMidiInterface: true, midiInterrupt: "nmi" }) });
        expect(built).toMatchObject({ hasMidiInterface: true, midiInterrupt: "nmi" });
    });
});

describe("Machine", () => {
    let deps;
    let fakeProcessor;

    beforeEach(() => {
        fakeProcessor = {
            uservia: {},
            acia: { addEventListener: vi.fn(), setRs423Handler: vi.fn() },
            teletextAdaptor: undefined,
            touchScreen: { onTransmit: vi.fn(), tryReceive: vi.fn(() => -1) },
            atommc: { SetMMCData: vi.fn() },
            initialise: vi.fn().mockResolvedValue(),
        };
        deps = {
            model: { isAtom: false, hasDiscDrives: true, cyclesPerSecond: 2000000, cmosOverride: undefined },
            settings: settings(),
            parsedQuery: {},
            keyLayout: "physical",
            cpuMultiplier: 1,
            extraRoms: [],
            stationId: 101,
            userPort: {},
            printer: { attach: vi.fn() },
            speechOutput: { onTransmit: vi.fn() },
            video: {},
            audioHandler: { soundChip: {}, ddNoise: {}, relayNoise: {}, initialise: vi.fn().mockResolvedValue() },
            dbgr: {},
            cmosStorage: () => ({}),
            onNotice: vi.fn(),
            onLoadFailure: vi.fn(),
            build: vi.fn(() => fakeProcessor),
        };
    });

    afterEach(teardownDom);

    const make = () => new Machine(deps);

    it("builds the processor with everything bolted on and attaches the printer", () => {
        const machine = make();
        expect(machine.processor).toBe(fakeProcessor);
        const [model, fittings] = deps.build.mock.calls[0];
        expect(model).toBe(deps.model);
        expect(fittings.cmos).toBe(machine.cmos);
        expect(fittings.config).toBe(machine.spec);
        expect(Object.isFrozen(fittings.config)).toBe(true);
        expect(fittings.music5000).toBeNull();
        expect(deps.printer.attach).toHaveBeenCalledWith(fakeProcessor);
    });

    it("hands an Atom's AtoMMC the gamepad, so the pad works its joystick port", () => {
        deps.model = { ...deps.model, isAtom: true };
        deps.gamepad = {};
        fakeProcessor.atommc = { attachGamepad: vi.fn() };
        make();
        expect(fakeProcessor.atommc.attachGamepad).toHaveBeenCalledWith(deps.gamepad);
    });

    it("gives a Master and a Compact each their own settings from the page's storage", () => {
        const MasterSettingsRegister = 0x30;
        const masterBytes = Array.from({ length: 64 }, (_, address) => address);
        const compactBytes = Array.from({ length: 128 }, (_, address) => 0xff - address);
        const storage = { cmosRam: JSON.stringify(masterBytes), compactEeprom: JSON.stringify(compactBytes) };
        deps.cmosStorage = () => storage;
        deps.model = findModel("MasterCompact");
        expect(make().cmos.inspect().bytes).toEqual(compactBytes);
        deps.model = findModel("Master");
        expect(make().cmos.inspect().registers[MasterSettingsRegister]).toBe(masterBytes[MasterSettingsRegister]);
    });

    it("fits an Econet only when asked", () => {
        expect(make().econet).toBeNull();
        deps.settings = settings({ hasEconet: true });
        expect(make().econet).toBeTruthy();
    });

    it("passes on the ACIA's and teletext adaptor's notices, after its own when *CONFIGURE settings cannot be kept", () => {
        deps.cmosStorage = () => Object.freeze({});
        fakeProcessor.acia = Object.assign(new EventTarget(), { setRs423Handler: vi.fn() });
        fakeProcessor.teletextAdaptor = new EventTarget();
        make();
        const notice = (message) => new NoticeEvent({ message, title: "Serial" });
        fakeProcessor.acia.dispatchEvent(notice("From the ACIA"));
        fakeProcessor.teletextAdaptor.dispatchEvent(notice("From the teletext adaptor"));
        expect(deps.onNotice.mock.calls.map(([{ message }]) => message)).toEqual([
            expect.stringContaining("*CONFIGURE will not be kept"),
            "From the ACIA",
            "From the teletext adaptor",
        ]);
    });

    describe("start", () => {
        const startDeps = () => {
            const slots = {
                drive: (index) => `drive ${index}`,
                deck: "the deck",
                load: vi.fn().mockResolvedValue("loaded"),
            };
            return { media: { slots }, autoBoot: { insertBasic: vi.fn().mockResolvedValue() } };
        };

        it("initialises the audio and the processor, then wires the RS-423 handler", async () => {
            const machine = make();
            await machine.start(startDeps());
            expect(deps.audioHandler.initialise).toHaveBeenCalled();
            expect(fakeProcessor.initialise).toHaveBeenCalled();
            expect(fakeProcessor.acia.setRs423Handler).toHaveBeenCalled();
        });

        it("speaks what the machine transmits and forwards it to the touchscreen", async () => {
            const machine = make();
            await machine.start(startDeps());
            const handler = fakeProcessor.acia.setRs423Handler.mock.calls[0][0];
            handler.onTransmit(65);
            expect(fakeProcessor.touchScreen.onTransmit).toHaveBeenCalledWith(65);
            expect(deps.speechOutput.onTransmit).toHaveBeenCalledWith(65);
        });

        it("loads both discs and the tape into their slots, naming in the URL what the URL named", async () => {
            const machine = make();
            const started = startDeps();
            await machine.start({
                ...started,
                discImage: "elite.ssd",
                discImageInUrl: false,
                secondDiscImage: "sth:B.zip",
                tape: "t.uef",
            });
            const { load } = started.media.slots;
            expect(load).toHaveBeenCalledWith(
                "drive 0",
                expect.objectContaining({ ref: "elite.ssd", kind: "disc", title: "elite.ssd" }),
                { inUrl: false, recent: false, entry: "default" },
            );
            expect(load).toHaveBeenCalledWith("drive 1", expect.objectContaining({ ref: "sth:B.zip", source: "sth" }), {
                recent: false,
                entry: "url",
            });
            expect(load).toHaveBeenCalledWith("the deck", expect.objectContaining({ ref: "t.uef", kind: "tape" }), {
                recent: false,
                entry: "url",
            });
        });

        it("counts nothing a page starts with as loaded recently, even what the URL names", async () => {
            const machine = make();
            const started = startDeps();
            await machine.start({ ...started, discImage: "chuckie.ssd", discImageInUrl: true });
            expect(started.media.slots.load).toHaveBeenCalledWith("drive 0", expect.anything(), {
                inUrl: true,
                recent: false,
                entry: "url",
            });
        });

        it("finishes booting whatever became of an image", async () => {
            const machine = make();
            const started = startDeps();
            started.media.slots.load.mockResolvedValue("failed");
            await expect(machine.start({ ...started, discImage: "gone.ssd", tape: "t.uef" })).resolves.toBeDefined();
        });

        it("reports an image that fails to load", async () => {
            const machine = make();
            const started = startDeps();
            const error = new Error("404");
            started.media.slots.load.mockRejectedValue(error);
            await machine.start({ ...started, discImage: "gone.ssd" });
            expect(deps.onLoadFailure).toHaveBeenCalledWith("disc gone.ssd", error);
        });

        it("only loads an MMC image on an Atom", async () => {
            const machine = make();
            await machine.start({ ...startDeps(), mmcImage: "sd.img" });
            expect(fakeProcessor.atommc.SetMMCData).not.toHaveBeenCalled();
        });

        it("inserts a BASIC program to run when asked", async () => {
            const machine = make();
            const started = startDeps();
            await machine.start({ ...started, embedBasic: "10 PRINT", basicNeedsRun: false });
            expect(started.autoBoot.insertBasic).toHaveBeenCalledWith(expect.anything(), true);
        });
    });

    describe("replaying what the machine has run", () => {
        const ProgramAt = 0x2000;
        const UserVia = 0xfe60;
        const AciaData = 0xfe09;
        const SerialUla = 0xfe10;
        const SerialUlaRs423 = 0x40;
        const word = (address) => [address & 0xff, address >>> 8];
        const sta = (address) => [0x8d, ...word(address)];
        const lda = (value) => [0xa9, value];
        const jmp = (address) => [0x4c, ...word(address)];
        const Printed = "P";
        // A digit, which the touchscreen on the same RS-423 takes as its mode.
        const Spoken = "1".charCodeAt(0);
        const PrintAndSpeak = [
            ...lda(Printed.charCodeAt(0)),
            ...sta(UserVia + ViaRegister.ORAnh),
            ...lda(PcrCa2High),
            ...sta(UserVia + ViaRegister.PCR),
            ...lda(PcrCa2Low),
            ...sta(UserVia + ViaRegister.PCR),
            ...lda(SerialUlaRs423),
            ...sta(SerialUla),
            ...lda(Spoken),
            ...sta(AciaData),
        ];
        const SpinAt = ProgramAt + PrintAndSpeak.length;

        it.each([
            ["stepping back", ({ history }) => expect(history.stepBack(false)).toBeNull()],
            ["previewing a rewind", ({ history, start }) => previewFrame(history, start)],
        ])(
            "sends the host nothing it printed or spoke again when %s, and the machine still has it all",
            (_, replay) => {
                deps.model = findModel("B-DFS1.2");
                deps.printer = new Printer();
                deps.build = (model, { config }) => new model.Cpu(model, { ...nullIo({ model }), config });
                const machine = make();
                const cpu = machine.processor;
                cpu.reset(true);
                machine.setupRs423Handler();
                loadBytes(cpu, ProgramAt, [...PrintAndSpeak, ...jmp(SpinAt)]);
                cpu.pc = ProgramAt;
                const history = new ReplayHistory(cpu);
                const start = cpu.snapshotState();
                history.taken(start, null);
                const runProgram = () => {
                    while (cpu.pc !== SpinAt) singleStep(cpu);
                    singleStep(cpu);
                };
                runProgram();
                const sent = () => [deps.printer.text, deps.speechOutput.onTransmit.mock.calls];
                expect(sent()).toEqual([Printed, [[Spoken]]]);

                replay({ cpu, history, start });

                expect(sent()).toEqual([Printed, [[Spoken]]]);
                expect(cpu.uservia.ifr & IntCa1).toBe(IntCa1);
                expect(cpu.touchScreen.mode).toBe(1);
                cpu.restoreState(start);
                runProgram();
                expect(sent()).toEqual([Printed + Printed, [[Spoken], [Spoken]]]);
            },
        );
    });
});
