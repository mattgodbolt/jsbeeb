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
    model: { name: "B-DFS1.2" },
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

    it("does not fit the BBC MIDI interface to an Atom", () => {
        const atomSettings = settings({ hasMidiInterface: true, model: findModel("Atom-Tape") });
        expect(build({ settings: atomSettings }).hasMidiInterface).toBe(false);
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
            audioHandler: { soundChip: {}, ddNoise: {}, relayNoise: {} },
            dbgr: {},
            cmosStorage: () => ({}),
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

    it("speaks what the machine transmits and forwards it to the touchscreen", () => {
        const machine = make();
        machine.setupRs423Handler();
        const handler = fakeProcessor.acia.setRs423Handler.mock.calls[0][0];
        handler.onTransmit(65);
        expect(fakeProcessor.touchScreen.onTransmit).toHaveBeenCalledWith(65);
        expect(deps.speechOutput.onTransmit).toHaveBeenCalledWith(65);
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
