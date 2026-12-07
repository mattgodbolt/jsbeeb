// Fakes out various 6502s for testing purposes.

import { FakeAtomVideo, FakeVideo } from "./video.js";
import { FakeSoundChip } from "./soundchip.js";
import { coProcessorModelFor, TEST_6502, TEST_65C02, TEST_65C12 } from "./models.js";
import { machineSpec, nullIo } from "./machine-spec.js";
import { DefaultStationId, Econet, FileServerStationId } from "./econet.js";

const soundChip = new FakeSoundChip();

function econetFor(model, { econet, stationId }) {
    if (!econet) {
        if (stationId !== undefined) throw new Error("A station number needs Econet fitted");
        return null;
    }
    const station = stationId ?? DefaultStationId;
    if (!Number.isInteger(station) || station < 1 || station >= FileServerStationId)
        throw new Error(
            `Station ${station} is not 1 to ${FileServerStationId - 1}; the file server is ${FileServerStationId}`,
        );
    return new Econet(station, model.cyclesPerSecond);
}

function cmosInitialFrom({ initial = null, ...unknown }) {
    if (Object.keys(unknown).length) throw new Error(`Unknown cmos options: ${Object.keys(unknown).join(", ")}`);
    return initial;
}

export function fake6502(model, opts = {}) {
    model = model || TEST_6502;
    const econet = econetFor(model, opts);
    return new model.Cpu(model, {
        ...nullIo({
            video: opts.video ?? (model.isAtom ? new FakeAtomVideo() : new FakeVideo()),
            soundChip: opts.soundChip ?? soundChip,
            econet,
            model,
            cmosPersistence: opts.cmosPersistence,
            cmosInitial: cmosInitialFrom(opts.cmos ?? {}),
        }),
        config: machineSpec({
            tube: coProcessorModelFor(model, opts.tube ?? false),
            tubeCpuMultiplier: opts.tubeCpuMultiplier,
            cpuMultiplier: opts.cpuMultiplier,
            hasMusic5000: opts.hasMusic5000,
            hasTeletextAdaptor: opts.hasTeletextAdaptor,
            hasMidiInterface: opts.hasMidiInterface,
            hasAmxMouse: opts.hasAmxMouse,
            vdfsStore: opts.vdfsStore,
            os: opts.os,
            bankRoms: opts.bankRoms,
            extraRoms: opts.extraRoms,
            keymap: opts.keymap,
        }),
        cycleAccurate: opts.cycleAccurate,
    });
}

export function fake65C02() {
    return fake6502(TEST_65C02);
}

export function fake65C12() {
    return fake6502(TEST_65C12);
}
