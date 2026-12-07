// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Machine, buildEmulationConfig } from "../../src/web/machine.js";
import { nullIo } from "../../src/machine-spec.js";
import { CoProcessor, findModel, TubeModel } from "../../src/models.js";
import { Printer } from "../../src/printer.js";
import { NoticeEvent } from "../../src/notice.js";
import { ReplayHistory } from "../../src/replay.js";
import { previewFrame } from "../../src/web/rewind-thumbnail.js";
import { IntCa1, PcrCa2High, PcrCa2Low, ViaRegister, loadBytes, teardownDom } from "./helpers.js";
import { singleStep } from "../helpers/single-step.js";

describe("buildEmulationConfig", () => {
    const build = (overrides = {}) =>
        buildEmulationConfig({
            model: findModel("B-DFS1.2"),
            fittings: {},
            keyLayout: "physical",
            cpuMultiplier: 1,
            userPort: { read: () => 0xff, write: () => {} },
            printer: {},
            ...overrides,
        });

    it("hands over the URL's ROMs, those for a named bank among them", () => {
        const bankRoms = [{ bank: 7, rom: "banked.rom" }];
        expect(build({ fittings: { extraRoms: ["user.rom"], bankRoms } })).toMatchObject({
            bankRoms,
            extraRoms: ["user.rom"],
        });
    });

    it("hands over the VDFS store only when there is one", () => {
        const vdfs = {};
        expect(build({ fittings: { vdfs } }).vdfsStore).toBe(vdfs);
        expect(build().vdfsStore).toBeNull();
    });

    it("fits a tube only when a co-processor was asked for", () => {
        expect(build().tube).toBeNull();
    });

    it.each([
        ["B-DFS1.2", true, TubeModel],
        ["Master", true, findModel("Tube65C102")],
        ["B-DFS1.2", CoProcessor.turbo65c102, findModel("Tube65C102")],
        ["Master", CoProcessor.tube6502, TubeModel],
        ["Atom-Tape", CoProcessor.tube6502, null],
    ])("fits a %s asking for co-processor %o with the one it names", (name, tube, fitted) => {
        expect(build({ model: findModel(name), fittings: { tube } }).tube).toBe(fitted);
    });

    it("refuses a co-processor it does not know", () => {
        expect(() => build({ fittings: { tube: "Z80" } })).toThrow("Unknown co-processor: Z80");
    });

    it.each([
        ["B-DFS1.2", true],
        ["Master", true],
        ["MasterCompact", false],
        ["Atom-Tape", false],
    ])("fits the co-processor and the 1MHz bus's fittings to the %s only if it takes them", (name, takes) => {
        const asked = { tube: true, music5000: true, teletextAdaptor: true, midi: {} };
        const built = build({ model: findModel(name), fittings: asked });
        expect({
            tube: !!built.tube,
            hasMusic5000: built.hasMusic5000,
            hasTeletextAdaptor: built.hasTeletextAdaptor,
            hasMidiInterface: built.hasMidiInterface,
        }).toEqual({ tube: takes, hasMusic5000: takes, hasTeletextAdaptor: takes, hasMidiInterface: takes });
    });

    it("hands the selected MIDI address to the processor", () => {
        const built = build({ fittings: { midi: { address: 0xfc80 } } });
        expect(built).toMatchObject({ hasMidiInterface: true, midiAddress: 0xfc80 });
    });

    it("hands the selected MIDI interrupt pin to the processor", () => {
        const built = build({ fittings: { midi: { interrupt: "nmi" } } });
        expect(built).toMatchObject({ hasMidiInterface: true, midiInterrupt: "nmi" });
    });
});

describe("Machine", () => {
    let deps;
    let fakeProcessor;

    beforeEach(() => {
        fakeProcessor = {
            uservia: {},
            acia: { addEventListener: vi.fn() },
            teletextAdaptor: undefined,
        };
        deps = {
            model: { isAtom: false, hasDiscDrives: true, cyclesPerSecond: 2000000, cmosOverride: undefined },
            fittings: {},
            keyLayout: "physical",
            cpuMultiplier: 1,
            cmos: { store: null, initial: null },
            userPort: {},
            printer: { attach: vi.fn() },
            speechOutput: { onTransmit: vi.fn() },
            video: {},
            audioHandler: { soundChip: {}, ddNoise: {}, relayNoise: {} },
            onNotice: vi.fn(),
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

    it("keeps a Compact's settings in its EEPROM and a Master's in its CMOS", () => {
        const MasterSettingsRegister = 0x30;
        const masterBytes = Array.from({ length: 64 }, (_, address) => address);
        const compactBytes = Array.from({ length: 128 }, (_, address) => 0xff - address);
        deps.model = findModel("MasterCompact");
        deps.cmos = { store: { load: () => compactBytes, save() {} } };
        expect(make().cmos.inspect().bytes).toEqual(compactBytes);
        deps.model = findModel("Master");
        deps.cmos = { store: { load: () => masterBytes, save() {} } };
        expect(make().cmos.inspect().registers[MasterSettingsRegister]).toBe(masterBytes[MasterSettingsRegister]);
    });

    it("fits an Econet only when asked", () => {
        expect(make().econet).toBeNull();
        deps.fittings = { econet: { stationId: 101 } };
        expect(make().econet).toBeTruthy();
    });

    it("passes on the ACIA's and teletext adaptor's notices", () => {
        fakeProcessor.acia = new EventTarget();
        fakeProcessor.teletextAdaptor = new EventTarget();
        make();
        const notice = (message) => new NoticeEvent({ message, title: "Serial" });
        fakeProcessor.acia.dispatchEvent(notice("From the ACIA"));
        fakeProcessor.teletextAdaptor.dispatchEvent(notice("From the teletext adaptor"));
        expect(deps.onNotice.mock.calls.map(([{ message }]) => message)).toEqual([
            "From the ACIA",
            "From the teletext adaptor",
        ]);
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
