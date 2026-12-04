import { Cmos } from "./cmos.js";
import { FakeDdNoise } from "./ddnoise.js";
import { MasterAnfsRom } from "./econet.js";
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
        bankRoms: Object.freeze([...(given.bankRoms ?? SpecDefaults.bankRoms)]),
        extraRoms: Object.freeze([...(given.extraRoms ?? SpecDefaults.extraRoms)]),
    });
}

const Music5000Rom = "ample.rom";
const TeletextAdaptorRom = "ats-3.0.rom";

// The name the media resolver gives a ROM: the last part of its path or URL.
const romFileName = (rom) => rom.split(/[?#]/)[0].split("/").pop();

/**
 * The sideways ROMs a machine's fittings bring, in the order they claim banks: ANFS for Econet on a Master, the
 * Music 5000's and the teletext adaptor's. One the model's own ROMs or the caller's ROMs already hold, by file name,
 * is left out, so a caller can fit their own build of it.
 *
 * @param {{model: object, hasEconet: boolean, hasMusic5000: boolean, hasTeletextAdaptor: boolean,
 *   modelRoms: string[], callerRoms: string[]}} fittings
 * @returns {string[]}
 */
export function fittedRoms({ model, hasEconet, hasMusic5000, hasTeletextAdaptor, modelRoms, callerRoms }) {
    const present = new Set([...modelRoms, ...callerRoms].map(romFileName));
    return [
        ...(hasEconet && model.isMaster ? [MasterAnfsRom] : []),
        ...(hasMusic5000 ? [Music5000Rom] : []),
        ...(hasTeletextAdaptor ? [TeletextAdaptorRom] : []),
    ].filter((rom) => !present.has(romFileName(rom)));
}

/** Peripherals that go nowhere, for a machine run headless; `econet` is fitted if given, a
 * given `model` has its CMOS override applied and the CMOS keeps its settings in `cmosPersistence` if given. */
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
        cmos: new Cmos(cmosPersistence, model?.cmosOverride, econet),
        econet,
    };
}
