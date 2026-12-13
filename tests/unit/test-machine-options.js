// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { machineOptions } from "../../src/web/machine-options.js";
import { DefaultStationId } from "../../src/econet.js";
import { findModel } from "../../src/models.js";
import { teardownDom, toasts } from "./helpers.js";

const plainSettings = {
    model: findModel("B-DFS1.2"),
    coProcessor: false,
    hasMusic5000: false,
    hasTeletextAdaptor: false,
    hasAmxMouse: false,
    hasVideoNula: false,
    hasEconet: false,
    hasMidiInterface: false,
    midiAddress: 0xfc00,
    midiInterrupt: "none",
    keyLayout: "physical",
    mouseJoystickEnabled: false,
    microphoneChannel: undefined,
    displayMode: "rgb",
    audioOutput: "speaker",
    speakerAmount: 1,
    tubeCpuMultiplier: 1,
};
const midiOutput = { name: "the page's MIDI output" };
const page = { target: { name: "the document" }, monitor: { name: "the monitor" } };
const fromThePage = {
    bankRoms: [{ bank: 4, rom: "banked.rom" }],
    driveTracks: ["eighty", "auto"],
    vdfs: { name: "the VDFS folder" },
    statsNode: { name: "the audio chart" },
    audio: { name: "the page's BeebAudio" },
    keymap: [{ host: "ENTER", key: "COPY" }],
};

const optionsFrom = ({ settings = {}, parsedQuery = {}, storage = () => window.localStorage } = {}) =>
    machineOptions({
        settings: { ...plainSettings, ...settings },
        parsedQuery,
        ...fromThePage,
        midiOutput,
        storage,
        page,
    });

const at = (options, path) => path.split(".").reduce((value, key) => value?.[key], options);

describe("machineOptions", () => {
    afterEach(teardownDom);

    it.each([
        [{ settings: { coProcessor: true } }, "fittings.tube", true],
        [{ settings: { hasMusic5000: true } }, "fittings.music5000", true],
        [{ settings: { hasTeletextAdaptor: true } }, "fittings.teletextAdaptor", true],
        [{ settings: { hasAmxMouse: true } }, "fittings.amxMouse", true],
        [{ settings: { hasVideoNula: true } }, "fittings.videoNula", true],
        [{ settings: { hasEconet: false }, parsedQuery: { stationId: 9 } }, "fittings.econet", null],
        [{ settings: { hasEconet: true }, parsedQuery: { stationId: 9 } }, "fittings.econet", { stationId: 9 }],
        [{ settings: { hasMidiInterface: false } }, "fittings.midi", null],
        [
            { settings: { hasMidiInterface: true, midiAddress: 0xfc80, midiInterrupt: "nmi" } },
            "fittings.midi",
            { address: 0xfc80, interrupt: "nmi", output: midiOutput },
        ],
        [{ parsedQuery: { rom: ["a.rom", "", "b.rom"] } }, "fittings.extraRoms", ["a.rom", "b.rom"]],
        [{ settings: { keyLayout: "natural" } }, "input.keyLayout", "natural"],
        [{ settings: { mouseJoystickEnabled: true } }, "input.mouseJoystick", true],
        [{ settings: { microphoneChannel: 2 } }, "input.microphoneChannel", 2],
        [{}, "input.target", page.target],
        [{}, "input.monitor", page.monitor],
        [{}, "fittings.bankRoms", fromThePage.bankRoms],
        [{}, "fittings.vdfs", fromThePage.vdfs],
        [{}, "input.keymap", fromThePage.keymap],
        [{}, "input.keepKeys", "#paste-text, #media-panel, .panel-field"],
        [{}, "input.keepShortcuts", "#paste-text"],
        [{}, "drives.tracks", fromThePage.driveTracks],
        [{}, "archives", false],
        [{}, "tuning.statsNode", fromThePage.statsNode],
        [{ settings: { displayMode: "pal" } }, "display.mode", "pal"],
        [{}, "display.replaceCanvas", true],
        [{ settings: { audioOutput: "line" } }, "sound.output", "line"],
        [{ settings: { speakerAmount: 0.5 } }, "sound.speakerAmount", 0.5],
        [{ parsedQuery: { mute: true } }, "sound.muted", true],
        [{ parsedQuery: { noseek: true } }, "sound.discNoise", false],
        [{}, "sound.audio", fromThePage.audio],
        [{ parsedQuery: { cpuMultiplier: 2 } }, "tuning.cpuMultiplier", 2],
        [{ settings: { tubeCpuMultiplier: 4 } }, "tuning.tubeCpuMultiplier", 4],
        [{ parsedQuery: { videoCyclesBatch: 64 } }, "tuning.videoCyclesBatch", 64],
        [{ parsedQuery: { glEnabled: false } }, "tuning.gl", false],
        [{ parsedQuery: { lowLatency: false } }, "tuning.lowLatency", false],
        [{ parsedQuery: { fakeVideo: true } }, "tuning.fakeVideo", true],
        [{ parsedQuery: { frameSkip: 3 } }, "tuning.frameSkip", 3],
        [{ parsedQuery: { fasttape: true } }, "tuning.fastTape", true],
        [{ parsedQuery: { audioLatencyMs: 80 } }, "tuning.audioLatencyMs", 80],
        [{ parsedQuery: { audiofilterfreq: 5000, audiofilterq: 2 } }, "tuning.audioFilter", { freq: 5000, q: 2 }],
    ])("takes %o as %s", (given, path, expected) => {
        expect(at(optionsFrom(given), path)).toEqual(expected);
    });

    it("warns of an Econet station a machine cannot have, and uses the default", () => {
        const options = optionsFrom({ settings: { hasEconet: true }, parsedQuery: { stationId: 254 } });
        expect(options.fittings.econet).toEqual({ stationId: DefaultStationId });
        expect(toasts()).toEqual([expect.stringContaining("Station 254 is not 1 to 253")]);
    });

    it("keeps the CMOS in the page's storage, and says so when it cannot", () => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        const storage = {};
        const {
            cmos: { store: cmos },
        } = optionsFrom({ storage: () => storage });
        cmos.save(new Array(64).fill(1));
        expect(cmos.load()).toEqual(new Array(64).fill(1));
        optionsFrom({ storage: () => Object.freeze({}) }).cmos.store.save([]);
        expect(toasts()).toEqual([expect.stringContaining("*CONFIGURE will not be kept")]);
    });

    it("keeps a Master's and a Compact's settings apart in the page's storage", () => {
        const masterBytes = Array.from({ length: 64 }, (_, address) => address);
        const compactBytes = Array.from({ length: 128 }, (_, address) => 0xff - address);
        const storage = { cmosRam: JSON.stringify(masterBytes), compactEeprom: JSON.stringify(compactBytes) };
        const cmosFor = (name) =>
            optionsFrom({ settings: { model: findModel(name) }, storage: () => storage }).cmos.store;
        expect(cmosFor("MasterCompact").load()).toEqual(compactBytes);
        expect(cmosFor("Master").load()).toEqual(masterBytes);
    });
});
