import { Cmos } from "./cmos.js";
import { Pcd8572 } from "./pcd8572.js";
import { FakeDdNoise } from "./ddnoise.js";
import { FakeMusic5000 } from "./music5000.js";
import { FakeRelayNoise } from "./relaynoise.js";
import { FakeSoundChip } from "./soundchip.js";
import { FakeVideo } from "./video.js";

const NullUserPort = {
    write() {},
    read() {
        return 0xff;
    },
};

const SpecDefaults = {
    keyLayout: "physical",
    cpuMultiplier: 1,
    tubeCpuMultiplier: 1,
    videoCyclesBatch: 0,
    tube: null,
    hasMusic5000: false,
    hasTeletextAdaptor: false,
    hasAmxMouse: false,
    vdfsStore: null,
    hasMidiInterface: false,
    midiAddress: 0xfc00,
    midiInterrupt: "none",
    midiOutput: null,
    fittedRoms: [],
    bankRoms: [],
    extraRoms: [],
    userPort: NullUserPort,
    printerPort: null,
    getGamepads: () => [],
};

/**
 * What a machine is fitted with and how it is driven, complete and frozen:
 * every field is present, an unknown one is an error, and an undefined
 * override means the default. It is the `config` a CPU is built with.
 */
export function machineSpec(overrides = {}) {
    const unknown = Object.keys(overrides).filter((field) => !Object.hasOwn(SpecDefaults, field));
    if (unknown.length) throw new Error(`Unknown machine spec fields: ${unknown.join(", ")}`);
    const given = Object.fromEntries(Object.entries(overrides).filter(([, value]) => value !== undefined));
    return Object.freeze({
        ...SpecDefaults,
        ...given,
        fittedRoms: Object.freeze([...(given.fittedRoms ?? SpecDefaults.fittedRoms)]),
        bankRoms: Object.freeze([...(given.bankRoms ?? SpecDefaults.bankRoms)]),
        extraRoms: Object.freeze([...(given.extraRoms ?? SpecDefaults.extraRoms)]),
    });
}

/** The CMOS RAM `model` has, the Compact's EEPROM or else the Master's clock chip, keeping its settings in `persistence`. */
export function cmosFor(model, persistence, econet) {
    return model?.hasEeprom ? new Pcd8572(persistence, econet) : new Cmos(persistence, model?.cmosOverride, econet);
}

/** Peripherals that go nowhere, for a machine run headless; `econet` is fitted if given. `model` picks the CMOS RAM,
 * so a Compact needs it for its EEPROM, and applies its CMOS override; the chip keeps its settings in
 * `cmosPersistence` if given. */
export function nullIo({
    video = new FakeVideo(),
    soundChip = new FakeSoundChip(),
    econet = null,
    model = null,
    cmosPersistence,
} = {}) {
    return {
        dbgr: { setCpu() {} },
        video,
        soundChip,
        ddNoise: new FakeDdNoise(),
        relayNoise: new FakeRelayNoise(),
        music5000: new FakeMusic5000(),
        cmos: cmosFor(model, cmosPersistence, econet),
        econet,
    };
}
