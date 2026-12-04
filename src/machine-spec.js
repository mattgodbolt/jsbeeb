import { Cmos } from "./cmos.js";
import { FakeDdNoise } from "./ddnoise.js";
import { MasterAnfsRom } from "./econet.js";
import { KeyLayout } from "./keymap.js";
import { splitImage } from "./media-resolver.js";
import { FakeMusic5000 } from "./music5000.js";
import { Pcd8572 } from "./pcd8572.js";
import { FakeRelayNoise } from "./relaynoise.js";
import { FakeSoundChip } from "./soundchip.js";
import { FakeVideo } from "./video.js";

const NullUserPort = {
    write() {},
    read() {
        return 0xff;
    },
};

export const MidiInterrupt = Object.freeze({ none: "none", irq: "irq", nmi: "nmi" });

const SpecDefaults = {
    keyLayout: KeyLayout.physical,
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
    midiInterrupt: MidiInterrupt.none,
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

/** The CMOS RAM `model` has, the Compact's EEPROM or else the Master's clock chip, keeping its settings in `persistence`. */
export function cmosFor(model, persistence, econet) {
    return model?.hasEeprom ? new Pcd8572(persistence, econet) : new Cmos(persistence, model?.cmosOverride, econet);
}

const Music5000Rom = "ample.rom";
const TeletextAdaptorRom = "ats-3.0.rom";

const romFileName = (rom) => splitImage(rom).image.split(/[?#]/)[0].split("/").pop();

/**
 * The sideways ROMs a BBC's fittings bring, in the order they claim banks (ANFS for Econet on a Master, the Music
 * 5000's and the teletext adaptor's), and the caller's extra ROMs left to place after them. Names compare by file
 * name. A fitting's ROM the model's ROMs or the caller's named banks hold already is not fitted again; one the caller's
 * extra ROMs hold is fitted from the caller's reference, in the fitting's bank, so their own build replaces it.
 *
 * @param {{model: object, hasEconet: boolean, hasMusic5000: boolean, hasTeletextAdaptor: boolean, modelRoms: string[],
 *   bankRoms: {bank: number, rom: string}[], extraRoms: string[]}} machine
 * @returns {{fittedRoms: string[], extraRoms: string[]}}
 */
export function romsForFittings({
    model,
    hasEconet,
    hasMusic5000,
    hasTeletextAdaptor,
    modelRoms,
    bankRoms,
    extraRoms,
}) {
    const held = new Set([...modelRoms, ...bankRoms.map(({ rom }) => rom)].map(romFileName));
    const remaining = [...extraRoms];
    const callersOwn = (rom) => {
        const index = remaining.findIndex((extra) => romFileName(extra) === romFileName(rom));
        return index < 0 ? rom : remaining.splice(index, 1)[0];
    };
    const fittedRoms = [
        ...(hasEconet && model.isMaster ? [MasterAnfsRom] : []),
        ...(hasMusic5000 ? [Music5000Rom] : []),
        ...(hasTeletextAdaptor ? [TeletextAdaptorRom] : []),
    ]
        .filter((rom) => !held.has(romFileName(rom)))
        .map(callersOwn);
    return { fittedRoms, extraRoms: remaining };
}

/** The CPU's debugger hook for a machine with no debugger attached to it. */
export const NoDebugger = Object.freeze({ setCpu() {} });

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
        dbgr: NoDebugger,
        video,
        soundChip,
        ddNoise: new FakeDdNoise(),
        relayNoise: new FakeRelayNoise(),
        music5000: new FakeMusic5000(),
        cmos: cmosFor(model, cmosPersistence, econet),
        econet,
    };
}
